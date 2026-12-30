// What `.claude/hooks/shift-limits.sh` runs while a shift file exists: stops a
// shift on time and on budget (Docs/AUTOPILOT_MANDATE.md § 3).
//
// The shift's values are pinned outside the repo the first time they are seen,
// and only the pinned session (with its subagents, which share its id) is
// limited, until 60 minutes after the pinned deadline.
//
// Limits: the pin is a file under the home directory, owned by the same user as
// the agent, so it resists edits, not a determined process. Values changed
// before the first tool call are pinned as changed. A resumed or forked session
// under a new id is limited only if the shift file names it; `budget-check`
// stops it either way.
//
// Limits: shell commands can't be judged reliably. From minute 105 only the
// obvious writes are denied (commits stay allowed until just past the deadline,
// so finished work can be saved); after the deadline only a list of reading and
// handover commands, and the shift record's writer, runs. Neither is a sandbox: a script, an interpreter one-liner
// or an unusual quoting gets past them, and so does anything that launches work
// without the launch tools below (a forked skill, a new `claude` process).

import { execFileSync } from "node:child_process";
import {
	existsSync,
	linkSync,
	mkdirSync,
	readFileSync,
	readdirSync,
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
	ticketOfPrompt,
} from "./budget-guard.js";
import {
	type ShiftFile,
	pinDir,
	primaryCheckout,
	readShiftFile,
} from "./shift-file.js";

const NO_NEW_WORK_MINUTE = 85;
const WRAP_UP_MINUTE = 105;
const MAX_SHIFT_MS = 120 * 60_000;
/** After the deadline plus this, a shift is over and limits nothing. */
const GRACE_MS = 60 * 60_000;
const BUDGET_CACHE_MS = 30_000;
/** A launch that never reports a start (refused elsewhere, or a built-in that fires no event). */
const PENDING_MS = 2 * 60_000;
/** An agent waiting on a background task makes no tool calls for a long while. */
const SILENT_AGENT_MS = 30 * 60_000;
/** How long after the deadline finished work may still be committed. */
const SAVE_MS = 5 * 60_000;
const REVIEWER = "reviewer";
const PLANNER = "planner";
const IMPLEMENTER = "implementer";
const RECORD_SCRIPT = "scripts/shift-record.sh";
/** What the record script runs. */
const RECORD_SOURCES = [
	"scripts",
	"packages/ci/src",
	"packages/core/src/usage-capture",
];

/** A shift's paperwork is merged by a reviewer, up to the end of the save window. */
const MERGE_RE =
	/^\s*(git fetch (-q )?origin develop\s*&&\s*)?git show origin\/develop:scripts\/merge-pr\.sh\s*\|\s*bash -s -- \d+ [0-9a-f]{40}(\s+2>&1)?\s*$/;
const NEW_TICKET_RE = /^Docs\/tickets\/(queue|backlog)\/T-\d+[\w-]*\.md$/;

/** All that may be written from minute 105. Paths are relative to a checkout; a trailing slash means the whole folder. */
const WRITABLE_AFTER_WRAP_UP = [
	"tmp/shift.json",
	"tmp/handoff/",
	"Docs/tickets/shift-records/",
];

/** The hook's own files in a checkout; the pins are outside the repo. */
const STATE_FILES =
	/^tmp\/shift-(lanes\.json|budget\.json|lanes\.lock)([./]|$)/;
const STATE_DENIAL =
	"that is the shift hook's own state, which can't be written during a shift. tmp/shift.json is the only shift file to change.";

/** Launches of one plain agent: the ticket cap's exceptions apply to these only. */
const AGENT_TOOLS = ["Agent", "Task"];
/** Everything that starts agents. */
const LAUNCH_TOOLS = [
	...AGENT_TOOLS,
	"Workflow",
	"RemoteTrigger",
	"mcp__ccd_session__start_session",
];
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
		prompt?: string;
		name?: string;
		to?: string;
		recipient?: string;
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
	/** develop's commit when the shift was first seen. */
	developCommit?: string;
}

/** `tmp/shift-lanes.json`: times are when an agent was last heard from. */
interface Lanes {
	shiftId: string;
	running: Record<string, number>;
	/** Launches allowed but not yet started; an empty type is the default agent. */
	pending: Record<
		string,
		{ type: string; at: number; resumes?: string; ticket?: string }
	>;
	/** Tickets whose implementer has started. One still pending is on its launch. */
	launched?: string[];
	seen: string[];
	/** Agent ids by the name they were launched under. */
	names: Record<string, string>;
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

/** Whether the shift has written its record, so only paperwork is left to merge. */
function recordWritten(shift: ShiftFile, { root }: Context): boolean {
	const dir = join(
		root,
		"tmp/worktrees",
		shift.shiftId,
		"Docs/tickets/shift-records",
	);
	return (
		existsSync(dir) &&
		readdirSync(dir).some((name) => name.endsWith(`-${shift.shiftId}.md`))
	);
}

/** A ticket develop doesn't have, in the shift's own worktree: a finding being filed. */
function isNewTicket(
	path: string,
	shift: ShiftFile,
	context: Context,
): boolean {
	const worktree = join(context.root, "tmp/worktrees", shift.shiftId);
	const absolute = resolve(context.cwd, path);
	if (!absolute.startsWith(`${worktree}/`)) return false;
	const relative = absolute.slice(worktree.length + 1);
	if (!NEW_TICKET_RE.test(relative) || !context.developCommit) return false;
	try {
		gitOutput(context.root, [
			"cat-file",
			"-e",
			`${context.developCommit}:${relative}`,
		]);
		return false;
	} catch {
		return true;
	}
}

function isHookState(path: string, context: Context): boolean {
	const expanded = path.replace(/^(~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir());
	const absolute = resolve(context.cwd, expanded);
	return (
		`${absolute}/`.startsWith(`${pinDir()}/`) ||
		STATE_FILES.test(repoPath(absolute, context) ?? "")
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
	mkdirSync(join(root, "tmp"), { recursive: true });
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
				: { shiftId, running: {}, pending: {}, seen: [], names: {} };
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

/** The ticket this call launches an implementer for, or null. */
function implementerTicket({
	tool_name,
	tool_input,
}: HookInput): string | null {
	return AGENT_TOOLS.includes(tool_name ?? "") &&
		tool_input?.subagent_type === IMPLEMENTER
		? ticketOfPrompt(tool_input.prompt ?? "")
		: null;
}

function rememberLaunch(lanes: Lanes, ticket: string | null | undefined): void {
	if (ticket && !lanes.launched?.includes(ticket)) {
		lanes.launched = [...(lanes.launched ?? []), ticket];
	}
}

const wasLaunched = (lanes: Lanes, ticket: string) =>
	lanes.launched?.includes(ticket) ||
	Object.values(lanes.pending).some((p) => p.ticket === ticket);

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
				if (lanes.seen.includes(id)) {
					for (const [key, p] of Object.entries(lanes.pending)) {
						if (p.resumes === id) delete lanes.pending[key];
					}
				} else {
					const [started] =
						Object.entries(lanes.pending).find(
							([, p]) =>
								!p.resumes && (p.type === "" || p.type === input.agent_type),
						) ?? [];
					// Claude Code also starts agents of its own, which may never report
					// a stop. One nobody launched counts from its first tool call.
					if (!started) return;
					rememberLaunch(lanes, lanes.pending[started]?.ticket);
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
				// The result can arrive before the start, which then finds nothing pending.
				if (input.hook_event_name === "PostToolUse") {
					rememberLaunch(lanes, implementerTicket(input));
				}
				const response = input.tool_response;
				const name = input.tool_input?.name;
				if (name && response?.agentId) lanes.names[name] = response.agentId;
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
		shift,
	});
	writeJson(path, { key, at: now.getTime(), verdict });
	return verdict;
}

function modeLimits(shift: ShiftFile, { root }: Context) {
	const config = parseBudgetConfig(
		readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8"),
	);
	return config.modes[resolveMode(config, new Date(shift.startedAt))];
}

/** Why the budget stops more work, or null. Work in flight may go on under the ticket cap alone. */
function budgetDenial(
	input: HookInput,
	shift: ShiftFile,
	inFlight: boolean,
	context: Context,
): string | null {
	const verdict = cachedBudget(input.session_id, shift, context);
	const onlyTicketCap =
		verdict.ticketCapHit &&
		!verdict.spendCapHit &&
		verdict.line.includes(TICKET_CAP_REASON);
	return verdict.ok || (inFlight && onlyTicketCap)
		? null
		: `${verdict.line}. Start no more work: finish what is open, then write the shift record.`;
}

/**
 * Why no lane is free, or null after reserving one. `target` is the agent a
 * message would wake. `firstOnly` is the reason to give if the ticket already
 * has its implementer, checked here so that parallel launches can't both pass.
 */
function reserveLane(
	input: HookInput,
	shift: ShiftFile,
	context: Context,
	target?: string,
	firstOnly?: string,
): string | null {
	const limit = modeLimits(shift, context).lanes;
	const ticket = implementerTicket(input);
	return withLanes(context, shift.shiftId, (lanes) => {
		if (firstOnly && ticket && wasLaunched(lanes, ticket)) return firstOnly;
		const id = target === undefined ? "" : (lanes.names[target] ?? target);
		if (id in lanes.running) return null;
		const used =
			Object.keys(lanes.running).length + Object.keys(lanes.pending).length;
		if (used >= limit) {
			return `lanes full (${used} of ${limit} in use): wait for a running agent to finish, or do the work in this agent.`;
		}
		lanes.pending[input.tool_use_id ?? `launch-${used}`] = {
			type: input.tool_input?.subagent_type ?? "",
			at: context.now.getTime(),
			...(lanes.seen.includes(id) && { resumes: id }),
			...(ticket && { ticket }),
		};
		return null;
	});
}

/** Whether this launches the implementer of a recorded ticket: see `Docs/implementation-notes.d/T-787.md`. */
function launchesRecordedTicket(
	input: HookInput,
	shift: ShiftFile,
	context: Context,
): boolean {
	const ticket = implementerTicket(input);
	if (ticket === null) return false;
	const { ticketCap } = modeLimits(shift, context);
	return shift.ticketsStarted.slice(0, ticketCap).includes(ticket);
}

/** Why a new agent may not start now, or a stopped one be woken, or null. */
function agentDenial(
	input: HookInput,
	shift: ShiftFile,
	minute: number,
	context: Context,
): string | null {
	const messaging = input.tool_name === "SendMessage";
	// The record PR's reviewer, which can only start once there is a record.
	const paperwork =
		input.tool_input?.subagent_type === REVIEWER &&
		input.tool_input.prompt?.includes(`chore/${shift.shiftId}-record`) ===
			true &&
		recordWritten(shift, context);
	if (minute >= WRAP_UP_MINUTE && !paperwork) {
		return "minute 105 passed: no agent may be started or continued. Push what exists, leave a handoff note, then write the shift record.";
	}
	const reviewer = input.tool_input?.subagent_type === REVIEWER;
	if (!messaging && minute >= NO_NEW_WORK_MINUTE && !reviewer) {
		return "minute 85 passed: no new work. Finish reviews (only the reviewer agent may launch, until minute 105), then write the shift record.";
	}
	try {
		const target = messaging
			? (input.tool_input?.to ?? input.tool_input?.recipient ?? "")
			: undefined;
		// Past the deadline the budget refuses everything, and the record PR
		// is judged as of the deadline instead.
		const judged = {
			...context,
			now: paperwork
				? new Date(Math.min(context.now.getTime(), Date.parse(shift.deadline)))
				: context.now,
		};
		// A plan may need fixing once the last ticket has started, as a PR needs review.
		const pastCap = reviewer || input.tool_input?.subagent_type === PLANNER;
		const underCap =
			messaging || (pastCap && AGENT_TOOLS.includes(input.tool_name ?? ""));
		const why = budgetDenial(input, shift, underCap, judged);
		if (why === null) return reserveLane(input, shift, context, target);
		// The one more thing the ticket cap alone allows: a recorded ticket's first implementer.
		return launchesRecordedTicket(input, shift, context) &&
			budgetDenial(input, shift, true, judged) === null
			? reserveLane(input, shift, context, target, why)
			: why;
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

const READ_ONLY_PROGRAMS = new Set(
	"[ awk basename cat cd column cut date diff dirname echo false file find grep head jq ls printf pwd realpath rg sed sleep sort stat tail test tr tree true uniq wc which".split(
		" ",
	),
);
const HANDOVER_GIT = new Set(
	"blame cat-file describe diff fetch for-each-ref grep log ls-files ls-remote merge-base push rev-parse show status".split(
		" ",
	),
);

const REST_PATH_RE =
	/^repos\/(\{owner\}\/\{repo\}|AWM-Development\/QuestLog)\/(pulls|pulls\/\d+|issues\/\d+\/comments)$/;

/** All a read may carry. Any other flag, joined short ones included, could set the method or send a body. */
const READ_FLAG_RE =
	/^(-[iqt]|--(paginate|slurp|include|silent)|--(jq|template|cache)(=.*)?)$/;
const TAKES_VALUE_RE = /^(-[qt]|--(jq|template|cache))$/;

/** A `gh api` GET of one path. */
function isPlainRead(args: string[]): boolean {
	const paths: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] ?? "";
		if (!arg.startsWith("-")) paths.push(arg);
		else if (!READ_FLAG_RE.test(arg)) return false;
		else if (TAKES_VALUE_RE.test(arg)) i++;
	}
	// GraphQL is a POST whatever the flags say.
	return paths.length === 1 && paths[0] !== "graphql";
}

/** The writing `gh api` calls a handover needs, and nothing else: open a PR into develop, edit a PR's body, comment on a PR. */
function isHandoverRequest(args: string[]): boolean {
	const fields = new Map<string, string>();
	const paths: string[] = [];
	let method: string | undefined;
	for (let i = 0; i < args.length; i++) {
		const [, flag, inline] =
			/^(--[\w-]+|-\w)(?:=(.*))?$/.exec(args[i] ?? "") ?? [];
		if (flag === undefined) {
			if (args[i]?.startsWith("-")) return false;
			paths.push(args[i] ?? "");
			continue;
		}
		const value = inline ?? args[++i] ?? "";
		if (["-f", "-F", "--field", "--raw-field"].includes(flag)) {
			const [key = "", ...rest] = value.split("=");
			if (fields.has(key) || rest.length === 0) return false;
			fields.set(key, rest.join("="));
		} else if (flag === "-X" || flag === "--method") {
			method = value;
		} else if (flag !== "-q" && flag !== "--jq") {
			return false;
		}
	}

	const [path = "", ...others] = paths;
	const kind = REST_PATH_RE.exec(path)?.[2];
	if (kind === undefined || others.length > 0) return false;
	const only = (...names: string[]) =>
		[...fields.keys()].every((key) => names.includes(key));
	if (kind === "pulls") {
		return (
			(method ?? "POST") === "POST" &&
			fields.get("base") === "develop" &&
			only("title", "head", "base", "body", "draft")
		);
	}
	const expected = kind.startsWith("issues") ? "POST" : "PATCH";
	const usual = expected === "POST" ? (method ?? "POST") : method;
	return usual === expected && fields.has("body") && only("body");
}

function gitOutput(dir: string, args: string[]): string {
	return execFileSync("git", args, {
		cwd: dir,
		encoding: "utf-8",
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
}

/** Whether the record script's code is as it was at shift start, uncommitted and new files included. */
function recordSourcesUnchanged({ root, developCommit }: Context): boolean {
	if (!developCommit) return false;
	try {
		gitOutput(root, [
			"diff",
			"--quiet",
			"--no-ext-diff",
			developCommit,
			"--",
			...RECORD_SOURCES,
		]);
		// Ignored files count: an untracked .js can stand in for a .ts.
		return (
			gitOutput(root, [
				"ls-files",
				"--others",
				"--",
				...RECORD_SOURCES,
				":(exclude)**/.DS_Store",
			]) === ""
		);
	} catch {
		return false;
	}
}

/** Why the record script may not run, or null. Nothing may come before, after or around it. */
function recordScriptDenial(command: string, context: Context): string | null {
	const segments = shellSegments(command);
	const alone =
		segments.length === 1 &&
		/^\s*bash\s/.test(command) &&
		segments[0]?.words[1] === RECORD_SCRIPT;
	if (!alone) return `run \`bash ${RECORD_SCRIPT}\` as a command of its own`;
	return recordSourcesUnchanged(context)
		? null
		: `${RECORD_SOURCES.join(", ")} are not as they were at shift start`;
}

/** Reading, pushing, handing over and writing the shift record; also committing while `saving`. */
function allowedAfterDeadline(
	words: string[],
	saving: boolean,
	context: Context,
): boolean {
	const [program = "", ...args] = words;
	// The shift record's writer, and only the primary checkout's copy, which
	// `start-shift.sh` has checked against develop.
	if (program === "bash") {
		return args[0] === RECORD_SCRIPT && resolve(context.cwd) === context.root;
	}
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
		if (sub === "add" || sub === "commit") return saving;
		return HANDOVER_GIT.has(sub);
	}
	if (program === "gh") {
		const [group, verb] = args;
		if (group === "api") {
			const rest = args.slice(1);
			return isPlainRead(rest) || isHandoverRequest(rest);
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

function shellSegments(command: string): Segment[] {
	const code = withoutHeredocs(command);
	return [code, ...substitutions(code)].flatMap(parseShell);
}

const commandWords = (words: string[]) => {
	const start = words.findIndex(
		(w) =>
			!/^(\w+=.*|command|time|nohup|sudo|then|do|else|if|while|!|\{|\})$/.test(
				w,
			),
	);
	return start === -1 ? [] : words.slice(start);
};

/** The files a segment obviously writes, moves or removes. */
function writeTargets({ words, writes }: Segment): string[] {
	const [program = "", ...args] = commandWords(words);
	const targets = [...writes];
	if (program === "tee") targets.push(...operands(args));
	if (
		(program === "sed" || program === "perl") &&
		args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a))
	) {
		targets.push(args[args.length - 1] ?? "");
	}
	return targets;
}

/** Whether a command obviously writes the hook's own state, at any minute. */
function writesHookState(command: string, context: Context): boolean {
	let { cwd } = context;
	return shellSegments(command).some((segment) => {
		const [program = "", ...args] = commandWords(segment.words);
		const targets = writeTargets(segment);
		if (["rm", "mv", "truncate"].includes(program)) {
			targets.push(...operands(args));
		}
		if (["cp", "ln"].includes(program))
			targets.push(args[args.length - 1] ?? "");
		const here = { ...context, cwd };
		if (program === "cd") cwd = resolve(cwd, args[0] ?? "");
		return targets.some((target) => isHookState(target, here));
	});
}

/** Why a shell command may not run from minute 105, or null. */
function shellDenial(
	command: string,
	deadline: { past: boolean; saving: boolean },
	shift: ShiftFile,
	context: Context,
): string | null {
	if (
		deadline.saving &&
		MERGE_RE.test(command) &&
		recordWritten(shift, context)
	) {
		return null;
	}
	let { cwd } = context;
	const segments = shellSegments(command);
	if (deadline.past && segments.some((s) => s.words.includes(RECORD_SCRIPT))) {
		const running = segments.some(
			(s) => basename(commandWords(s.words)[0] ?? "") === "bash",
		);
		const why = running ? recordScriptDenial(command, context) : null;
		if (why !== null) return why;
	}
	for (const segment of segments) {
		const words = commandWords(segment.words);
		const here = { ...context, cwd };
		const [program = "", ...args] = words;
		const targets = writeTargets(segment);
		for (const target of targets) {
			const relative = /^(\d|-|\/dev\/null)?$/.test(target)
				? null
				: repoPath(target, here);
			if (
				relative !== null &&
				!isWritable(relative) &&
				(deadline.past || !isNewTicket(target, shift, here))
			)
				return `writes ${relative}`;
		}

		if (program === "cd") cwd = resolve(cwd, args[0] ?? "");
		if (program === "git") {
			const { sub } = parseGit(words, cwd);
			if (sub === "apply" || sub === "am") return `git ${sub} changes code`;
		}
		if (
			deadline.past &&
			words.length &&
			// A variable set in front of bash can change what it runs.
			((program === "bash" && words.length !== segment.words.length) ||
				!allowedAfterDeadline(words, deadline.saving, here))
		) {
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
	const saveUntil = Date.parse(shift.deadline) + SAVE_MS;
	const saving = past && now.getTime() < saveUntil;
	const wrapUp = past || minute >= WRAP_UP_MINUTE;
	const over = `the shift deadline ${shift.deadline} has passed: only reading, pushing and writing the shift record are allowed. Committing is allowed until ${new Date(saveUntil).toISOString()}. Limits lift 60 minutes after the deadline.`;
	const writable = `Only ${WRITABLE_AFTER_WRAP_UP.join(", ")} may be written.`;
	const handOver = `${writable} Push what is committed and put the handoff note in the PR.`;

	const file =
		input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "";
	const command = input.tool_input?.command ?? "";
	if (EDIT_TOOLS.includes(tool) && file && isHookState(file, context)) {
		return STATE_DENIAL;
	}
	if (SHELL_TOOLS.includes(tool) && writesHookState(command, context)) {
		return STATE_DENIAL;
	}

	// A subagent's message to the main session starts and continues nothing.
	const messaging =
		tool === "SendMessage" &&
		(input.tool_input?.to ?? input.tool_input?.recipient) !== "main";
	if (LAUNCH_TOOLS.includes(tool) || messaging) {
		if (past && !saving) return over;
		// In the save window only the record PR's reviewer gets through.
		const why = agentDenial(input, shift, minute, context);
		return why !== null && past ? over : why;
	}
	if (tool === "SendMessage") return null;
	if (EDIT_TOOLS.includes(tool)) {
		const relative = file ? repoPath(file, context) : null;
		if (!wrapUp || (relative !== null && isWritable(relative))) return null;
		if (!past && isNewTicket(file, shift, context)) return null;
		return past
			? `${over} ${writable}`
			: `minute 105 passed: no code edits. ${handOver}`;
	}
	if (SHELL_TOOLS.includes(tool)) {
		if (!wrapUp) return null;
		const why = shellDenial(command, { past, saving }, shift, context);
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

/** A shift as it was first seen, kept outside the repo. */
interface Pin extends ShiftFile {
	root: string;
	developCommit?: string;
	pinnedAt: number;
}

const pinPath = (shiftId: string) =>
	join(pinDir(), `${encodeURIComponent(shiftId)}.json`);

const isLive = (pin: Pin, now: Date) =>
	now.getTime() < Date.parse(pin.deadline) + GRACE_MS;

function loadPins(): Pin[] {
	if (!existsSync(pinDir())) return [];
	return readdirSync(pinDir())
		.filter((name) => name.endsWith(".json"))
		.flatMap((name) => readJson<Pin>(join(pinDir(), name)) ?? []);
}

function createPin(root: string, shift: ShiftFile, now: Date): Pin {
	const path = pinPath(shift.shiftId);
	const pin: Pin = { ...shift, root, pinnedAt: now.getTime() };
	try {
		pin.developCommit = gitOutput(root, [
			"rev-parse",
			"--verify",
			"refs/remotes/origin/develop",
		]);
	} catch {
		// Without it the record script is refused after the deadline.
	}
	mkdirSync(pinDir(), { recursive: true });
	writeFileSync(`${path}.${process.pid}`, JSON.stringify(pin));
	try {
		// Unlike a rename, a link never replaces a pin another hook just made.
		linkSync(`${path}.${process.pid}`, path);
		return pin;
	} catch {
		return readJson<Pin>(path) ?? pin;
	} finally {
		rmSync(`${path}.${process.pid}`, { force: true });
	}
}

/**
 * The shell half of the hook looks here. The line is when the last live pin
 * expires (epoch seconds) and that pin, so a failed check can tell a running
 * shift from a leftover.
 */
function markActive(dir: string, live: Pin[]): void {
	const marker = join(pinDir(), "active", dir.replaceAll("/", "-"));
	const [last] = [...live].sort(
		(a, b) => Date.parse(b.deadline) - Date.parse(a.deadline),
	);
	if (last) {
		const expiry = Math.floor((Date.parse(last.deadline) + GRACE_MS) / 1000);
		mkdirSync(dirname(marker), { recursive: true });
		writeFileSync(marker, `${expiry} ${pinPath(last.shiftId)}\n`);
	} else {
		rmSync(marker, { force: true });
	}
}

function readCappedShift(path: string): ShiftFile {
	const shift = readShiftFile(path);
	const latest = Date.parse(shift.startedAt) + MAX_SHIFT_MS;
	return Date.parse(shift.deadline) > latest
		? { ...shift, deadline: new Date(latest).toISOString() }
		: shift;
}

/** How the shift file has drifted from the pin, to say so in a denial. */
function drift(pin: Pin, file: ShiftFile | null): string {
	if (file === null) return "tmp/shift.json is gone";
	const same = (
		["shiftId", "sessionId", "startedAt", "deadline", "mode"] as const
	).every((key) => file[key] === pin[key]);
	return same ? "" : "tmp/shift.json no longer matches this shift";
}

/** Handles one hook call: exit code 2 with a reason on stderr denies, 0 lets it through. */
export function runShiftLimitsCli(
	{ raw, projectDir, now }: { raw: string; projectDir: string; now: Date },
	print: (line: string) => void = console.error,
): number {
	const dirs = [...new Set([primaryCheckout(projectDir), projectDir])];
	const pins = loadPins();
	const liveIn = (dir: string) =>
		pins.filter((pin) => pin.root === dir && isLive(pin, now));
	const root = dirs.find(
		(dir) =>
			existsSync(join(dir, "tmp", "shift.json")) || liveIn(dir).length > 0,
	);
	for (const dir of dirs) if (liveIn(dir).length === 0) markActive(dir, []);
	if (root === undefined) return 0;

	const shiftPath = join(root, "tmp", "shift.json");
	let file: ShiftFile | null = null;
	let unreadable: string | null = null;
	try {
		if (existsSync(shiftPath)) file = readCappedShift(shiftPath);
	} catch (error) {
		unreadable = (error as Error).message;
	}

	if (file) {
		const { shiftId, sessionId, ticketsStarted } = file;
		const pin = pins.find((p) => p.shiftId === shiftId);
		if (pin) {
			const tickets = [...new Set([...pin.ticketsStarted, ...ticketsStarted])];
			if (tickets.length > pin.ticketsStarted.length) {
				pin.ticketsStarted = tickets;
				writeJson(pinPath(shiftId), pin);
			}
			// A new shiftId from a session already on a shift is a change to that one.
		} else if (!liveIn(root).some((p) => p.sessionId === sessionId)) {
			pins.push(createPin(root, file, now));
		}
	}
	const live = liveIn(root);
	markActive(root, live);

	const input = JSON.parse(raw) as HookInput;
	const context: Context = { root, cwd: input.cwd ?? projectDir, now };
	const deny = (reason: string) => {
		print(
			`Shift limit: ${reason} If no shift is running, a person can clear this by deleting the file ${shiftPath} and the folder ${pinDir()}.`,
		);
		return 2;
	};
	const deciding = (input.hook_event_name ?? "PreToolUse") === "PreToolUse";
	const tool = input.tool_name ?? "";
	const caller = input.session_id;
	const [pin] = live
		.filter(
			(p) =>
				p.sessionId === caller ||
				(file?.shiftId === p.shiftId && file.sessionId === caller),
		)
		.sort((a, b) => a.pinnedAt - b.pinnedAt);

	const path =
		input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "";
	const editsOtherFile =
		EDIT_TOOLS.includes(tool) && repoPath(path, context) !== "tmp/shift.json";
	const startsAgents =
		LAUNCH_TOOLS.includes(tool) ||
		(tool === "SendMessage" &&
			(input.tool_input?.to ?? input.tool_input?.recipient) !== "main");

	// With no pin to say whose shift it is, an unreadable file stops everyone's
	// launches, and leaves editing alone.
	if (
		unreadable !== null &&
		deciding &&
		((pin && (startsAgents || editsOtherFile)) ||
			(live.length === 0 && startsAgents))
	) {
		return deny(
			`${unreadable}. No agent launches until it is fixed: rewrite tmp/shift.json (shiftId, sessionId, startedAt, deadline, mode, ticketsStarted; times end in Z or an offset).`,
		);
	}

	if (!pin) {
		// An id that has run and expired can't be used for a new shift.
		const spent = pins.find((p) => p.shiftId === file?.shiftId);
		const restarted =
			file?.sessionId === caller &&
			spent !== undefined &&
			!isLive(spent, now) &&
			drift(spent, file) !== "";
		return deciding && restarted && (startsAgents || editsOtherFile)
			? deny(
					`shift ${spent?.shiftId} already ran and expired: a new shift needs a new shiftId in tmp/shift.json.`,
				)
			: 0;
	}

	const { root: _, pinnedAt: __, developCommit, ...shift } = pin;
	context.developCommit = developCommit;
	if (!deciding) {
		record(input, shift, context);
		return 0;
	}
	const agent = input.agent_id;
	if (agent) {
		withLanes(context, shift.shiftId, (lanes) => heardFrom(lanes, agent, now));
	}
	const reason = denialFor(input, shift, context);
	if (reason === null) return 0;
	const changed = unreadable === null ? drift(pin, file) : "";
	return deny(
		changed ? `${reason} (${changed}: the pinned values still apply.)` : reason,
	);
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
