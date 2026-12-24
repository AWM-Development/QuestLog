// What `.claude/hooks/shift-limits.sh` runs while a shift file exists: stops a
// shift on time and on budget (Docs/AUTOPILOT_MANDATE.md § 3).
//
// Limits: shell commands can't be judged reliably. From minute 105 only the
// obvious writes are denied; after the deadline only a list of reading and
// handover commands runs. Neither is a sandbox: a script, an interpreter one-liner
// or an unusual quoting gets past them, and so does anything that launches work
// without the Agent tool.

import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	type BudgetVerdict,
	TICKET_CAP_REASON,
	evaluateBudget,
	parseBudgetConfig,
	resolveMode,
} from "./budget-guard.js";
import { type ShiftFile, findShiftFile, readShiftFile } from "./shift-file.js";

const NO_NEW_WORK_MINUTE = 85;
const WRAP_UP_MINUTE = 105;
const BUDGET_CACHE_MS = 30_000;
/** A launch that never reports a start (refused elsewhere, or a built-in that fires no event). */
const PENDING_MS = 2 * 60_000;
/** Longer than the longest foreground command, so a working agent is not dropped. */
const SILENT_AGENT_MS = 15 * 60_000;
const REVIEWER = "reviewer";

/** All that may be written from minute 105. Paths are relative to a checkout; a trailing slash means the whole folder. */
const WRITABLE_AFTER_WRAP_UP = [
	"tmp/shift.json",
	"tmp/handoff/",
	"Docs/tickets/shift-records/",
];

const LAUNCH_TOOLS = ["Agent", "Task"];
const EDIT_TOOLS = ["Edit", "Write", "NotebookEdit"];
const SHELL_TOOLS = ["Bash", "Monitor"];
const AFTER_DEADLINE_TOOLS = [
	"Read",
	"Grep",
	"Glob",
	"LS",
	"NotebookRead",
	"WebFetch",
	"WebSearch",
	"ToolSearch",
	"TodoWrite",
	"AskUserQuestion",
	"TaskOutput",
	"TaskStop",
	"TaskGet",
	"TaskList",
	"BashOutput",
	"KillShell",
	"SubagentHandback",
	"StructuredOutput",
];

export interface HookInput {
	hook_event_name?: string;
	session_id?: string;
	cwd?: string;
	tool_name?: string;
	tool_use_id?: string;
	tool_input?: {
		subagent_type?: string;
		file_path?: string;
		notebook_path?: string;
		command?: string;
	};
	tool_response?: { status?: string; agentId?: string };
	agent_id?: string;
	agent_type?: string;
}

interface Context {
	/** The checkout holding the shift file. */
	root: string;
	cwd: string;
	now: Date;
}

/** `tmp/shift-lanes.json`: times are when an agent was last heard from. */
interface Lanes {
	shiftId: string;
	running: Record<string, number>;
	/** Launches allowed but not yet started; an empty type is the default agent. */
	pending: Record<string, { type: string; at: number }>;
	seen: string[];
}

/** The path inside whichever checkout holds it, or null if outside the repo. */
function repoPath(path: string, { root, cwd }: Context): string | null {
	const absolute = resolve(cwd, path);
	if (!absolute.startsWith(`${root}/`)) return null;
	return absolute
		.slice(root.length + 1)
		.replace(/^(tmp|\.claude)\/worktrees\/[^/]+\//, "");
}

function isWritable(relative: string): boolean {
	return WRITABLE_AFTER_WRAP_UP.some((entry) =>
		entry.endsWith("/") ? `${relative}/`.startsWith(entry) : relative === entry,
	);
}

function writeJson(path: string, value: unknown): void {
	writeFileSync(`${path}.${process.pid}`, JSON.stringify(value));
	renameSync(`${path}.${process.pid}`, path);
}

function readJson<T>(path: string): T | null {
	try {
		return JSON.parse(readFileSync(path, "utf-8")) as T;
	} catch {
		return null;
	}
}

/** Parallel tool calls run parallel hooks, so the lane count is updated under a lock. */
function withLanes<T>(
	{ root, now }: Context,
	shiftId: string,
	update: (lanes: Lanes) => T,
): T {
	const path = join(root, "tmp", "shift-lanes.json");
	const lock = join(root, "tmp", "shift-lanes.lock");
	for (let attempt = 0; ; attempt++) {
		try {
			mkdirSync(lock);
			break;
		} catch (error) {
			if (attempt > 200) throw error;
			const held = statSync(lock, { throwIfNoEntry: false });
			// Left behind by a hook that was killed.
			if (held && Date.now() - held.mtimeMs > 10_000) {
				rmSync(lock, { recursive: true, force: true });
			}
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
		}
	}
	try {
		const saved = readJson<Lanes>(path);
		const lanes: Lanes =
			saved?.shiftId === shiftId
				? saved
				: { shiftId, running: {}, pending: {}, seen: [] };
		for (const [id, at] of Object.entries(lanes.running)) {
			if (now.getTime() - at > SILENT_AGENT_MS) delete lanes.running[id];
		}
		for (const [id, { at }] of Object.entries(lanes.pending)) {
			if (now.getTime() - at > PENDING_MS) delete lanes.pending[id];
		}
		const result = update(lanes);
		writeJson(path, lanes);
		return result;
	} finally {
		rmSync(lock, { recursive: true, force: true });
	}
}

function heardFrom(lanes: Lanes, id: string, now: Date): void {
	lanes.running[id] = now.getTime();
	if (!lanes.seen.includes(id)) lanes.seen.push(id);
}

/** Keeps the lane count from the events that can't deny anything. */
function record(input: HookInput, shift: ShiftFile, context: Context): void {
	withLanes(context, shift.shiftId, (lanes) => {
		const id = input.agent_id ?? "";
		switch (input.hook_event_name) {
			case "SubagentStart": {
				if (!id) return;
				// A resumed agent was never pending, so it takes no other launch's place.
				if (!lanes.seen.includes(id)) {
					const [started] =
						Object.entries(lanes.pending).find(
							([, p]) => p.type === "" || p.type === input.agent_type,
						) ?? [];
					// Claude Code also starts agents of its own, which may never report
					// a stop. One nobody launched counts from its first tool call.
					if (!started) return;
					delete lanes.pending[started];
				}
				heardFrom(lanes, id, context.now);
				return;
			}
			case "SubagentStop":
				delete lanes.running[id];
				return;
			default: {
				delete lanes.pending[input.tool_use_id ?? ""];
				const response = input.tool_response;
				if (response?.status === "completed" && response.agentId) {
					delete lanes.running[response.agentId];
				}
			}
		}
	});
}

/** The budget reads every transcript of the shift, so its answer is kept for a short while. */
function cachedBudget(
	sessionId: string | undefined,
	shift: ShiftFile,
	{ root, now }: Context,
): BudgetVerdict {
	const path = join(root, "tmp", "shift-budget.json");
	const key = JSON.stringify([
		sessionId,
		shift,
		readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8"),
	]);
	const cached = readJson<{ key: string; at: number; verdict: BudgetVerdict }>(
		path,
	);
	const age = now.getTime() - (cached?.at ?? 0);
	if (cached?.key === key && age >= 0 && age < BUDGET_CACHE_MS) {
		return cached.verdict;
	}
	const verdict = evaluateBudget({
		projectDir: root,
		claudeHomeDir: homedir(),
		now,
		sessionId,
	});
	writeJson(path, { key, at: now.getTime(), verdict });
	return verdict;
}

function laneLimit(shift: ShiftFile, { root }: Context): number {
	const config = parseBudgetConfig(
		readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8"),
	);
	return config.modes[resolveMode(config, new Date(shift.startedAt))].lanes;
}

/** Why a new agent may not start now, or null after reserving it a lane. */
function launchDenial(
	input: HookInput,
	shift: ShiftFile,
	minute: number,
	context: Context,
): string | null {
	if (minute >= WRAP_UP_MINUTE) {
		return "minute 105 passed: no new agents. Push what exists, leave a handoff note, then write the shift record.";
	}
	const type = input.tool_input?.subagent_type ?? "";
	const reviewer = type === REVIEWER;
	if (minute >= NO_NEW_WORK_MINUTE && !reviewer) {
		return "minute 85 passed: no new work. Finish reviews (only the reviewer agent may launch, until minute 105), then write the shift record.";
	}
	try {
		const verdict = cachedBudget(input.session_id, shift, context);
		const onlyTicketCap =
			verdict.ticketCapHit &&
			!verdict.spendCapHit &&
			verdict.line.includes(TICKET_CAP_REASON);
		if (!verdict.ok && !(reviewer && onlyTicketCap)) {
			return `${verdict.line}. Start no more work: finish what is open, then write the shift record.`;
		}
		const limit = laneLimit(shift, context);
		return withLanes(context, shift.shiftId, (lanes) => {
			const used =
				Object.keys(lanes.running).length + Object.keys(lanes.pending).length;
			if (used >= limit) {
				return `lanes full (${used} of ${limit} in use): wait for a running agent to finish, or do the work in this agent.`;
			}
			lanes.pending[input.tool_use_id ?? `launch-${used}`] = {
				type,
				at: context.now.getTime(),
			};
			return null;
		});
	} catch (error) {
		return `the budget can't be read (${(error as Error).message}): start no more work until that is fixed.`;
	}
}

interface Segment {
	words: string[];
	/** Redirection targets. */
	writes: string[];
}

/** A heredoc's body is data, not commands. */
const withoutHeredocs = (command: string) =>
	command.replace(
		/(?<!<)<<(?!<)-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\n|\)|$)/g,
		"$3",
	);

/** Enough shell to tell a command from text quoted inside it. */
function parseShell(command: string): Segment[] {
	const text = command.replace(/\\\r?\n/g, " ");
	const segments: Segment[] = [{ words: [], writes: [] }];
	let word: string | null = null;
	let redirect = false;
	const endWord = () => {
		if (word === null) return;
		const segment = segments[segments.length - 1] as Segment;
		(redirect ? segment.writes : segment.words).push(word);
		word = null;
		redirect = false;
	};
	const token =
		/'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\\([\s\S])|(&&|\|\||[;|\n()`])|([0-9&]?>>?[|&]?)|([ \t<]+)|(&)|([^'"\\;|&<>()` \t\n]+|[\s\S])/g;
	for (const match of text.matchAll(token)) {
		const [, single, double, escaped, separator, write, space, amp, plain] =
			match;
		if (separator || amp) {
			endWord();
			redirect = false;
			segments.push({ words: [], writes: [] });
		} else if (write) {
			endWord();
			redirect = true;
		} else if (space) {
			endWord();
		} else {
			word = (word ?? "") + (single ?? double ?? escaped ?? plain);
		}
	}
	endWord();
	return segments.filter((s) => s.words.length + s.writes.length > 0);
}

/** `$(…)` and backticks run even inside double quotes. */
function substitutions(command: string): string[] {
	const quietText = command.replace(/'[^']*'/g, "''");
	return [...quietText.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].map(
		(match) => match[1] ?? match[2] ?? "",
	);
}

const git = (dir: string, ...args: string[]): string[] =>
	execFileSync("git", ["-C", dir, ...args], {
		encoding: "utf-8",
		stdio: ["ignore", "pipe", "ignore"],
	})
		.split("\n")
		.filter(Boolean);

const operands = (args: string[]) => args.filter((a) => !a.startsWith("-"));

/** The git subcommand, where it runs, and its arguments. */
function parseGit(words: string[], cwd: string) {
	let dir = cwd;
	let i = 1;
	for (; words[i]?.startsWith("-"); i++) {
		if (words[i] === "-C") dir = resolve(dir, words[++i] ?? "");
		else if (words[i] === "-c") i++;
	}
	return { sub: words[i] ?? "", args: words.slice(i + 1), dir };
}

/** Whether every file a `git commit` in this command would take is on the writable list. */
function commitsOnlyWritable(
	commit: ReturnType<typeof parseGit>,
	adds: ReturnType<typeof parseGit>[],
	context: Context,
): boolean {
	const messageFlags = /^(-[a-zA-Z]*[mFCc]|--message|--file)$/;
	const paths = commit.args.filter(
		(arg, i) =>
			!arg.startsWith("-") && !messageFlags.test(commit.args[i - 1] ?? ""),
	);
	const takesAll =
		commit.args.some((a) => a === "--all" || /^-[a-zA-Z]*a/.test(a)) ||
		adds.some(({ args }) =>
			args.some((a) => ["-A", "--all", "-u", "--update", "."].includes(a)),
		);
	try {
		const top = git(commit.dir, "rev-parse", "--show-toplevel")[0] ?? "";
		const changed = takesAll
			? git(top, "status", "--porcelain", "-uall").map((l) => l.slice(3))
			: [];
		const named = [...adds.flatMap((a) => operands(a.args)), ...paths]
			.filter((p) => p !== ".")
			.map((p) => repoPath(p, { ...context, cwd: commit.dir }) ?? p);
		const staged = git(top, "diff", "--cached", "--name-only");
		return [...staged, ...changed, ...named].every(isWritable);
	} catch {
		return false;
	}
}

const READ_ONLY_PROGRAMS = new Set(
	"[ awk basename cat cd column cut date diff dirname echo false file find grep head jq ls printf pwd realpath rg sed sleep sort stat tail test tr tree true uniq wc which".split(
		" ",
	),
);
const HANDOVER_GIT = new Set(
	"add blame cat-file commit describe diff fetch for-each-ref grep log ls-files ls-remote merge-base push rev-parse show status".split(
		" ",
	),
);

/** Reading, pushing, handing over and writing the shift record. */
function allowedAfterDeadline(words: string[], context: Context): boolean {
	const [program = "", ...args] = words;
	if (READ_ONLY_PROGRAMS.has(program)) {
		return !(
			program === "find" &&
			args.some((a) => /^-(delete|exec|execdir|ok|fprint)/.test(a))
		);
	}
	if (program === "git") {
		const { sub, args: rest } = parseGit(words, context.cwd);
		if (sub === "branch") {
			return (
				operands(rest).length === 0 && !rest.some((a) => /^-[dDmM]/.test(a))
			);
		}
		if (sub === "remote") return operands(rest).length === 0;
		if (sub === "worktree" || sub === "stash") return rest[0] === "list";
		return HANDOVER_GIT.has(sub);
	}
	if (program === "gh") {
		const [group, verb] = args;
		if (group === "api") {
			return !args.some((a) =>
				/^(-X|-f|-F|--method|--input|--(raw-)?field)/.test(a),
			);
		}
		return (
			["pr", "issue", "run", "auth"].includes(group ?? "") &&
			/^(view|list|diff|checks|status|create|comment|edit)$/.test(verb ?? "")
		);
	}
	if (program === "tee") return true; // its targets are judged as writes
	if (program === "rm" || program === "mkdir") {
		return operands(args).every((path) => {
			const relative = repoPath(path, context);
			return (
				relative !== null &&
				(program === "rm"
					? relative === "tmp/shift.json"
					: isWritable(relative))
			);
		});
	}
	return false;
}

/** Why a shell command may not run from minute 105, or null. */
function shellDenial(
	command: string,
	pastDeadline: boolean,
	context: Context,
): string | null {
	const code = withoutHeredocs(command);
	const segments = [code, ...substitutions(code)].flatMap(parseShell);
	const adds: ReturnType<typeof parseGit>[] = [];
	let { cwd } = context;
	for (const { words: raw, writes } of segments) {
		const start = raw.findIndex(
			(w) =>
				!/^(\w+=.*|command|time|nohup|sudo|then|do|else|if|while|!|\{|\})$/.test(
					w,
				),
		);
		const words = start === -1 ? [] : raw.slice(start);
		const here = { ...context, cwd };
		const [program = "", ...args] = words;
		const targets = [...writes];
		if (program === "tee") targets.push(...operands(args));
		if (
			(program === "sed" || program === "perl") &&
			args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a))
		) {
			targets.push(args[args.length - 1] ?? "");
		}
		for (const target of targets) {
			const relative = /^(\d|-|\/dev\/null)?$/.test(target)
				? null
				: repoPath(target, here);
			if (relative !== null && !isWritable(relative))
				return `writes ${relative}`;
		}

		if (program === "cd") cwd = resolve(cwd, args[0] ?? "");
		if (program === "git") {
			const parsed = parseGit(words, cwd);
			if (parsed.sub === "add") adds.push(parsed);
			if (parsed.sub === "apply" || parsed.sub === "am") {
				return `git ${parsed.sub} changes code`;
			}
			if (parsed.sub === "commit" && !commitsOnlyWritable(parsed, adds, here)) {
				return "commits code";
			}
		}
		if (pastDeadline && words.length && !allowedAfterDeadline(words, here)) {
			return `\`${basename(program)}\` is not reading, pushing or handing over`;
		}
	}
	return null;
}

function denialFor(
	input: HookInput,
	shift: ShiftFile,
	context: Context,
): string | null {
	const tool = input.tool_name ?? "";
	const { now } = context;
	const minute = (now.getTime() - Date.parse(shift.startedAt)) / 60_000;
	const past = now.getTime() >= Date.parse(shift.deadline);
	const wrapUp = past || minute >= WRAP_UP_MINUTE;
	const over = `the shift deadline ${shift.deadline} has passed: only reading, pushing and writing the shift record are allowed. If no shift is running, delete tmp/shift.json.`;
	const writable = `Only ${WRITABLE_AFTER_WRAP_UP.join(", ")} may be written.`;
	const handOver = `${writable} Push what is committed and put the handoff note in the PR.`;

	if (LAUNCH_TOOLS.includes(tool)) {
		return past ? over : launchDenial(input, shift, minute, context);
	}
	if (tool === "SendMessage") {
		if (past) return over;
		return wrapUp
			? "minute 105 passed: no agent may be continued. Write the handoff notes and the shift record."
			: null;
	}
	if (EDIT_TOOLS.includes(tool)) {
		const path =
			input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "";
		const relative = path ? repoPath(path, context) : null;
		if (!wrapUp || (relative !== null && isWritable(relative))) return null;
		return past
			? `${over} ${writable}`
			: `minute 105 passed: no code edits. ${handOver}`;
	}
	if (SHELL_TOOLS.includes(tool)) {
		if (!wrapUp) return null;
		const why = shellDenial(input.tool_input?.command ?? "", past, context);
		if (why === null) return null;
		return past
			? `${over} (${why}.)`
			: `minute 105 passed: ${why}. ${handOver}`;
	}
	// MCP tools are read by their verb.
	const reads =
		AFTER_DEADLINE_TOOLS.includes(tool) ||
		/^mcp__.+__(get|list|search|read)(_|$)/.test(tool);
	return past && !reads ? over : null;
}

/** Handles one hook call: exit code 2 with a reason on stderr denies, 0 lets it through. */
export function runShiftLimitsCli(
	{ raw, projectDir, now }: { raw: string; projectDir: string; now: Date },
	print: (line: string) => void = console.error,
): number {
	const shiftPath = findShiftFile(projectDir);
	if (shiftPath === null) return 0;
	const input = JSON.parse(raw) as HookInput;
	const root = dirname(dirname(shiftPath));
	const context = { root, cwd: input.cwd ?? projectDir, now };
	const deny = (reason: string) => {
		print(`Shift limit: ${reason}`);
		return 2;
	};
	const deciding = (input.hook_event_name ?? "PreToolUse") === "PreToolUse";

	let shift: ShiftFile;
	try {
		shift = readShiftFile(shiftPath);
	} catch (error) {
		const tool = input.tool_name ?? "";
		const path =
			input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "";
		const fixing =
			EDIT_TOOLS.includes(tool) && repoPath(path, context) === "tmp/shift.json";
		const blocked = [...LAUNCH_TOOLS, ...EDIT_TOOLS, "SendMessage"];
		if (!deciding || fixing || !blocked.includes(tool)) return 0;
		return deny(
			`${(error as Error).message}. No agent launches or edits until it is fixed: rewrite tmp/shift.json (shiftId, sessionId, startedAt, deadline, mode, ticketsStarted; times end in Z or an offset), or delete it if no shift is running.`,
		);
	}

	if (!deciding) {
		record(input, shift, context);
		return 0;
	}
	const agent = input.agent_id;
	if (agent) {
		withLanes(context, shift.shiftId, (lanes) => heardFrom(lanes, agent, now));
	}
	const reason = denialFor(input, shift, context);
	return reason === null ? 0 : deny(reason);
}

// realpath, so a symlinked checkout can't make this silently do nothing.
if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
	process.exitCode = runShiftLimitsCli({
		raw: readFileSync(0, "utf-8"),
		projectDir: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
		now: new Date(),
	});
}
