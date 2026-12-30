// Writes the machine part of a shift record, from tmp/shift.json, the budget
// guard's figures and GitHub. Run by `scripts/shift-record.sh`. A source that
// can't be read is recorded as unknown: the record still gets written. It also
// writes the PR's title to tmp/shift-title.
//   [--stop <why>] [--security-finding <n>]... [--filed <pr>=...]... [--ask <id>]...
//   --not-started <the SHIFT_NOT_STARTED line> [--id <shiftId>]
//   --title plans|report   only the title
// It refuses, until the deadline, while a review finding has no ticket, or a
// --security-finding names no private ticket (it records only their count), or
// an --ask names no open gate or `status:owner` ticket.

import { randomBytes } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
	parseBudgetConfig,
	resolveMode,
	shiftSpend,
} from "../../core/src/usage-capture/budget-guard.js";
import {
	type BudgetMode,
	type ShiftFile,
	primaryCheckout,
	readShiftFile,
} from "../../core/src/usage-capture/shift-file.js";
import {
	type Need,
	type RecordedTicket,
	type ShiftRecord,
	formatRecord,
	needsSentence,
	parseRecord,
	plansBranch,
	recordPath,
} from "../../core/src/usage-capture/shift-record.js";
import {
	isEntryPoint,
	readFilesAtRef,
	resolveRepoRoot,
} from "./guard-utils.js";
import {
	BLOCKED_UNKNOWN,
	type ListedIssue,
	NO_STATUS,
	SECURITY_REPO,
	bareTitle,
	isGate,
	ownIssuesAt,
	ticketConfigAt,
} from "./issues.js";
import { gateIssues } from "./morning-facts.js";
import { prChecker } from "./pr-guard.js";
import {
	type ReviewSources,
	readiness,
	reviewNotes,
	reviewSources,
} from "./pr-readiness.js";
import {
	NO_REASON,
	type PullDetails,
	ReadError,
	failureReason,
	fullMessage,
	isPrivateId,
	listPulls,
	ticketOf,
} from "./pulls.js";
import { type TitleKind, shiftTitle, ticketFiles } from "./shift-title.js";
import {
	type Judged,
	type ShiftPulls,
	findingGaps,
	forAlexBlock,
	mergeable,
	needsOfAlex,
	parseFiled,
	unfinishedLines,
} from "./shift-wrapup.js";

const PROSE = `## Unfinished and next command

## Problems

## Notes
`;

export interface WriteDeps extends ReviewSources {
	/** The primary checkout. */
	root: string;
	claudeHomeDir: string;
	now: Date;
	sessionId: string | undefined;
	pulls: () => PullDetails[];
	/** Every file under Docs/tickets/ on develop, path to content. */
	developTickets: () => Map<string, string>;
	/** The ticket author's issues; absent or null where tickets are files. */
	ownIssues?: () => ListedIssue[] | null;
	/** The private repo's tickets; absent or null as `ownIssues` is. */
	securityTickets?: () => ListedIssue[] | null;
	/** Before the one retry of a failed issue read. */
	retryWaitMs: number;
}

/** `list` is null where tickets are files; the whole is null if unread. */
type Issues = { list: ListedIssue[] | null } | null;

/** Starts the line for a retry that worked. */
const SECOND_TRY = "- Issues read on the second try:";

/** `failureReason`, saying where to look when the record has nothing to add. */
function recordReason(error: unknown): string {
	const reason = failureReason(error);
	return reason === NO_REASON ? `${reason}; see the shift's output` : reason;
}

/** Tried twice. `problem` is given the record's line about a failed read. */
function readIssues(
	deps: WriteDeps,
	print: (line: string) => void,
	problem: (line: string) => void = () => {},
): Issues {
	const read = () => ({ list: deps.ownIssues?.() ?? null });
	let first: unknown;
	try {
		return read();
	} catch (error) {
		first = error;
		Atomics.wait(
			new Int32Array(new SharedArrayBuffer(4)),
			0,
			0,
			deps.retryWaitMs,
		);
	}
	return attempt(print, "issues", () => {
		try {
			const issues = read();
			print(
				`RECORD_WARNING: issues read on the second try: ${fullMessage(first)}`,
			);
			problem(`${SECOND_TRY} ${recordReason(first)}`);
			return issues;
		} catch (error) {
			problem(
				`${BLOCKED_UNKNOWN} the issues couldn't be listed: ${recordReason(error)}`,
			);
			throw error;
		}
	});
}

/** Starts the line for private tickets that couldn't be read. */
const SECURITY_UNKNOWN = "- Security tickets unknown:";

interface Security {
	/** Null when unread; empty where tickets are files. */
	tickets: ListedIssue[] | null;
	problem: string[];
}

function readSecurity(
	deps: WriteDeps,
	print: (line: string) => void,
): Security {
	try {
		return { tickets: deps.securityTickets?.() ?? [], problem: [] };
	} catch (error) {
		print(`RECORD_WARNING: security tickets unknown: ${fullMessage(error)}`);
		return {
			tickets: null,
			problem: [`${SECURITY_UNKNOWN} ${recordReason(error)}`],
		};
	}
}

/** A bare flag, which `parseArgs` would reject, is kept as an empty value. */
const bareFindings = (argv: string[]) =>
	argv.map((arg, i) =>
		arg === "--security-finding" && (argv[i + 1] ?? "--").startsWith("--")
			? `${arg}=`
			: arg,
	);

/** The count of private tickets named, or null, with why, when it can't be told. */
function countFindings(
	values: string[],
	{ tickets }: Security,
): { count: number | null; gap?: string } {
	const numbers = values.map((v) => Number(v.match(/^(?:S-)?(\d+)$/)?.[1]));
	if (numbers.some(Number.isNaN)) {
		return {
			count: null,
			gap: "--security-finding needs the private ticket's number: file it first",
		};
	}
	if (tickets === null) return { count: null };
	const known = new Set(tickets.map((t) => t.issueNumber));
	const missing = numbers.filter((n) => !known.has(n));
	if (missing.length > 0) {
		return {
			count: null,
			gap: `--security-finding ${missing.join(", ")}: no such ticket in the private repo`,
		};
	}
	return { count: new Set(numbers).size };
}

const ticketIssues = (list: ListedIssue[]) =>
	list.filter((issue) => !isGate(issue));

/** Every ticket a finding may be filed as. */
const filableIds = (list: ListedIssue[] | null, dir: string) =>
	new Set((list ? ticketIssues(list) : ticketFiles(dir)).map((t) => t.id));

/** What may be asked about, id to title. Null when the issues are unread. */
function askable(issues: Issues, dir: string): Map<string, string> | null {
	if (issues === null) return null;
	if (issues.list === null) {
		const folder = join(dir, "Docs/tickets/gated");
		const names = existsSync(folder) ? readdirSync(folder) : [];
		return new Map(
			names.flatMap((name): [string, string][] => {
				const [, id, title] =
					(name.endsWith(".md") &&
						readFileSync(join(folder, name), "utf-8").match(
							/^# (G-\d+) — (.*)$/m,
						)) ||
					[];
				return id && title ? [[id, title]] : [];
			}),
		);
	}
	const owned = ticketIssues(issues.list).filter(
		(i) => i.state === "open" && i.status === "owner",
	);
	return new Map([
		...gateIssues(issues.list).map((g): [string, string] => [g.id, g.title]),
		...owned.map((i): [string, string] => [i.id, bareTitle(i.title)]),
	]);
}

const ASK_ID_RE = /^([TG]-|#)\d+$/;

/**
 * What `--ask` adds to the record. A new value that names nothing open is
 * refused while it can still be filed; one an earlier run took is kept.
 */
function readAsks(
	given: string[] | undefined,
	earlier: Pick<ShiftRecord, "asks" | "needs"> | undefined,
	open: Map<string, string> | null,
	late: boolean,
): {
	asks: string[];
	needs: Pick<Need, "ask" | "text" | "unconfirmed">[];
	problems: string[];
} {
	const asks = given ?? earlier?.asks ?? [];
	const bad = (given ?? []).filter((value) =>
		open ? !open.has(value) : !ASK_ID_RE.test(value),
	);
	if (bad.length > 0 && !late) {
		throw new Error(
			`--ask ${bad.join(", ")}: it takes the id of an open gate or status:owner ticket. File it first, then pass its id.`,
		);
	}
	return {
		asks,
		needs: asks.map((value) => {
			const title = open?.get(value);
			if (title !== undefined) {
				return { ask: value, text: `${title} (${value})` };
			}
			// Confirmed by an earlier run, so closing since doesn't unconfirm it.
			const known = earlier?.needs?.find(
				(n) => n.ask === value && !n.unconfirmed,
			);
			if (known) return { ask: value, text: known.text };
			return {
				...(ASK_ID_RE.test(value) && { ask: value }),
				text: `${value} (unconfirmed)`,
				unconfirmed: true,
			};
		}),
		problems: bad.map(
			(value) =>
				`- Asks: ${value} is no open gate or status:owner ticket: file it`,
		),
	};
}

/** Skipped every night until someone labels it. */
function unlabelled(issues: Issues): string[] {
	const ids = ticketIssues(issues?.list ?? [])
		.filter((i) => i.state === "open" && i.status === undefined)
		.map((i) => i.id);
	return ids.length > 0 ? [`${NO_STATUS} ${ids.join(", ")}`] : [];
}

/** The shift's open PRs, the plans first, each judged. */
function judged(
	shiftId: string,
	tickets: string[],
	pulls: PullDetails[],
	deps: WriteDeps,
	ticketIds: () => Set<string>,
	print: (line: string) => void,
): ShiftPulls {
	const open = pulls.filter((pr) => pr.state === "open");
	const judge = (pr: PullDetails): Judged => {
		const unjudged = { ...pr, scopeSha: null, scopeJob: undefined };
		// A draft plans PR still comes before every ticket PR.
		if (pr.draft) {
			return { ...unjudged, state_: { ready: false, reason: "still a draft" } };
		}
		return (
			attempt(print, `review of PR #${pr.number}`, () => {
				const me = deps.me();
				const comments = deps.comments(pr.number);
				const checks = deps.checks(pr.sha);
				return {
					...pr,
					state_: readiness(pr, me, {
						...deps,
						comments: () => comments,
						checks: () => checks,
						ticketIds,
					}),
					scopeSha: reviewNotes(me, pr.sha, comments).scopeSha,
					scopeJob: checks.find((c) => c.name.startsWith("Ticket Guards"))?.id,
				};
			}) ?? {
				...unjudged,
				state_: { ready: false, reason: "review or checks unknown" },
			}
		);
	};
	const plans = open.find((pr) => pr.head === plansBranch(shiftId));
	return {
		plans: plans && judge(plans),
		tickets: tickets
			.flatMap((id) => open.filter((pr) => ticketOf(pr) === id))
			.map(judge),
	};
}

/** The body with the script's block at the top, in place of an earlier one. */
function withForAlex(body: string, block: string): string {
	const rest = body.replace(/^## For Alex\n[\s\S]*?(?=^## |(?![\s\S]))/m, "");
	return `${block}\n${rest.replace(/^\n+/, "")}`;
}

/** The script's own lines under a heading, in place of its earlier ones. */
function withLines(
	body: string,
	heading: string,
	prefixes: string[],
	lines: string[],
): string {
	const kept = body
		.split("\n")
		.filter((line) => !prefixes.some((prefix) => line.startsWith(prefix)))
		.join("\n");
	if (lines.length === 0) return kept;
	const title = `## ${heading}\n`;
	const block = `${title}\n${lines.join("\n")}\n`;
	return kept.includes(title)
		? kept.replace(new RegExp(`^${title}\n?`, "m"), () => `${block}\n`)
		: `${kept.trimEnd()}\n\n${block}`;
}

/** Null, with a warning, for a source that can't be read. */
function attempt<T>(
	print: (line: string) => void,
	what: string,
	read: () => T,
): T | null {
	try {
		return read();
	} catch (error) {
		print(`RECORD_WARNING: ${what} unknown: ${fullMessage(error)}`);
		return null;
	}
}

function budgetAt(root: string, at: Date) {
	const config = parseBudgetConfig(
		readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8"),
	);
	const mode: BudgetMode = resolveMode(config, at);
	return { mode, capUsd: config.modes[mode].usdCap };
}

/** Null when the issues couldn't be read. */
function blockedIds(dir: string, issues: Issues): Set<string> | null {
	if (issues === null) return null;
	if (issues.list) {
		return new Set(
			ticketIssues(issues.list)
				.filter((i) => i.state === "open" && i.status === "blocked")
				.map((i) => i.id),
		);
	}
	const folder = join(dir, "Docs/tickets/blocked");
	const names = existsSync(folder) ? readdirSync(folder) : [];
	return new Set(names.flatMap((name) => name.match(/^T-\d+/) ?? []));
}

/** Null when the list that would say so is unread. */
function blockedFor(
	id: string,
	blocked: Set<string> | null,
	{ tickets }: Security,
): Set<string> | null {
	if (!isPrivateId(id)) return blocked;
	return (
		tickets &&
		new Set(tickets.filter((t) => t.status === "blocked").map((t) => t.id))
	);
}

function recordedTicket(
	id: string,
	pulls: PullDetails[] | null,
	blocked: Set<string> | null,
): Omit<RecordedTicket, "usd"> {
	const mine = (pulls ?? []).filter((pr) => ticketOf(pr) === id);
	const merged = mine.filter((pr) => pr.mergedAt);
	const open = mine.filter((pr) => pr.state === "open");
	const kept = merged.length + open.length > 0 ? [...merged, ...open] : mine;
	// Unmerged, with blocked unread, any state could be wrong.
	const outcome = merged.length
		? "merged"
		: blocked === null
			? "unknown"
			: blocked.has(id)
				? "blocked"
				: pulls === null
					? "unknown"
					: open.some((pr) => !pr.draft)
						? "ready"
						: open.length
							? "draft"
							: mine.length
								? "closed"
								: "no PR";
	return { id, outcome, prs: kept.map((pr) => pr.number) };
}

function neverStarted(
	line: string,
	id: string | undefined,
	deps: WriteDeps,
	print: (line: string) => void,
): ShiftRecord {
	const at = deps.now.toISOString();
	const stamp = at.replace(/[-:]|\.\d+/g, "");
	const budget = attempt(print, "budget", () => budgetAt(deps.root, deps.now));
	return {
		shiftId: id ?? `shift-${stamp}-${randomBytes(2).toString("hex")}`,
		sessionId: deps.sessionId ?? null,
		mode: budget?.mode ?? null,
		started: false,
		startedAt: at,
		endedAt: at,
		spentUsd: 0,
		capUsd: budget?.capUsd ?? null,
		tickets: [],
		mergeOrder: [],
		reverts: [],
		securityFinding: 0,
		stopReason: line,
	};
}

function ran(
	shift: ShiftFile,
	dir: string,
	pulls: PullDetails[] | null,
	issues: Issues,
	security: Security,
	stop: string | undefined,
	deps: WriteDeps,
	print: (line: string) => void,
): Omit<ShiftRecord, "mergeOrder" | "needs"> {
	const { now } = deps;
	const deadline = Date.parse(shift.deadline);
	const spend = attempt(print, "spend", () =>
		shiftSpend({ shift, claudeHomeDir: deps.claudeHomeDir }),
	);
	if (spend?.unpricedModels.length) {
		print(
			`RECORD_WARNING: no price for ${spend.unpricedModels.join(", ")}: the spend leaves it out`,
		);
	}
	const blocked = blockedIds(dir, issues);
	const ids = new Set([
		...shift.ticketsStarted,
		...(spend?.byTicket.keys() ?? []),
	]);
	const tickets = [...ids].map((id) => ({
		...recordedTicket(id, pulls, blockedFor(id, blocked, security)),
		usd: spend?.unpricedTickets.has(id) ? null : cents(spend?.byTicket.get(id)),
	}));

	return {
		shiftId: shift.shiftId,
		sessionId: shift.sessionId,
		mode: shift.mode,
		started: true,
		startedAt: shift.startedAt,
		endedAt: new Date(Math.min(now.getTime(), deadline)).toISOString(),
		// A total that leaves a model out is not the spend.
		spentUsd: spend?.unpricedModels.length ? null : cents(spend?.spentUsd),
		capUsd:
			attempt(
				print,
				"budget",
				() => budgetAt(deps.root, new Date(shift.startedAt)).capUsd,
			) ?? null,
		tickets,
		reverts: (pulls ?? [])
			.filter(
				(pr) =>
					/^Revert\b/.test(pr.title) &&
					pr.mergedAt &&
					Date.parse(pr.createdAt) >= Date.parse(shift.startedAt),
			)
			.map((pr) => pr.number),
		// Counted by the caller, which has the earlier record.
		securityFinding: 0,
		stopReason:
			stop ??
			(now.getTime() > deadline
				? "not recorded: written after the deadline"
				: "not recorded"),
	};
}

const cents = (usd: number | undefined) =>
	usd === undefined ? null : Math.round(usd * 100) / 100;

/** The PRs a shift answers for: its tickets' and its plans', unless dropped. */
function reviewedPulls(
	record: Pick<ShiftRecord, "shiftId" | "tickets">,
	pulls: PullDetails[],
): PullDetails[] {
	const numbers = new Set(record.tickets.flatMap((t) => t.prs));
	return pulls.filter(
		(pr) =>
			(numbers.has(pr.number) || pr.head === plansBranch(record.shiftId)) &&
			(pr.state === "open" || pr.mergedAt),
	);
}

/** Writes the title where `git commit -F` and `gh api -F title=@` can read it. */
function writeTitle(
	kind: TitleKind,
	startedAt: string,
	dir: string | null,
	issues: Issues,
	deps: WriteDeps,
	print: (line: string) => void,
): void {
	// Unread issues name no new tickets.
	const filed =
		issues && issues.list === null
			? undefined
			: ticketIssues(issues?.list ?? [])
					.filter((i) => Date.parse(i.createdAt) >= Date.parse(startedAt))
					.map((i) => i.id);
	const develop = attempt(print, "develop's tickets", deps.developTickets);
	// With no list, every ticket would look new.
	const title = shiftTitle(
		kind,
		startedAt,
		develop === null ? null : dir,
		develop ?? new Map(),
		filed,
	);
	mkdirSync(join(deps.root, "tmp"), { recursive: true });
	writeFileSync(join(deps.root, "tmp/shift-title"), title);
	print(`SHIFT_TITLE: ${title}`);
}

/** Returns the exit code. */
export function runWriteShiftRecord(
	argv: string[],
	deps: WriteDeps,
	print: (line: string) => void = console.log,
): number {
	try {
		const { values } = parseArgs({
			args: bareFindings(argv),
			options: {
				stop: { type: "string" },
				"not-started": { type: "string" },
				id: { type: "string" },
				"security-finding": { type: "string", multiple: true },
				filed: { type: "string", multiple: true },
				ask: { type: "string", multiple: true },
				title: { type: "string" },
			},
		});
		const notStarted = values["not-started"];
		const shift =
			notStarted === undefined
				? readShiftFile(join(deps.root, "tmp/shift.json"))
				: null;
		// The shift's worktree, so the record is committed with its bookkeeping.
		const inWorktree = (id: string) => {
			const worktree = join(deps.root, "tmp/worktrees", id);
			return existsSync(worktree) ? worktree : deps.root;
		};
		const kind = values.title;
		if (kind !== undefined) {
			if (shift === null || (kind !== "plans" && kind !== "report")) {
				throw new Error("--title takes plans or report, during a shift");
			}
			writeTitle(
				kind,
				shift.startedAt,
				inWorktree(shift.shiftId),
				kind === "report" ? readIssues(deps, print) : { list: null },
				deps,
				print,
			);
			return 0;
		}

		const readProblems: string[] = [];
		const issues = readIssues(deps, print, (line) => readProblems.push(line));
		const flagged = values["security-finding"];
		const security: Security =
			shift !== null || flagged
				? readSecurity(deps, print)
				: { tickets: [], problem: [] };
		let pulls: PullDetails[] | null = null;
		let machine: Omit<ShiftRecord, "mergeOrder" | "needs">;
		if (shift === null) {
			const { mergeOrder: _, ...never } = neverStarted(
				notStarted ?? "",
				values.id,
				deps,
				print,
			);
			machine = never;
		} else {
			pulls = attempt(print, "pull requests", () =>
				deps.pulls().filter((pr) => pr.sameRepo && pr.base === "develop"),
			);
			machine = ran(
				shift,
				inWorktree(shift.shiftId),
				pulls,
				issues,
				security,
				values.stop,
				deps,
				print,
			);
		}
		const dir = inWorktree(machine.shiftId);
		const path = join(dir, recordPath(machine));
		const earlier = existsSync(path)
			? parseRecord(readFileSync(path, "utf-8"), path)
			: null;
		const filed = {
			...earlier?.record.filed,
			...parseFiled(values.filed ?? []),
		};
		const inTime = shift && deps.now.getTime() < Date.parse(shift.deadline);
		const findings: {
			count: ShiftRecord["securityFinding"];
			gap?: string;
		} = flagged
			? countFindings(flagged, security)
			: { count: earlier ? earlier.record.securityFinding : 0 };
		if (findings.gap && inTime) throw new Error(findings.gap);
		const asked = readAsks(
			values.ask,
			earlier?.record,
			askable(issues, dir),
			shift !== null && !inTime,
		);

		const problems: string[] = [];
		if (machine.started) {
			if (pulls === null) {
				problems.push("the PRs couldn't be listed, so no review was checked");
			} else {
				const reviewed = reviewedPulls(machine, pulls).map((pr) => ({
					number: pr.number,
					sha: pr.sha,
					comments: attempt(print, `review of PR #${pr.number}`, () =>
						deps.comments(pr.number),
					),
				}));
				const me = reviewed.length
					? (attempt(print, "account", deps.me) ?? "")
					: "";
				const { gaps, unread } = findingGaps(
					reviewed.map((pr) => (me ? pr : { ...pr, comments: null })),
					me,
					filed,
					issues && filableIds(issues.list, dir),
					Boolean(issues?.list),
				);
				if (gaps.length > 0 && inTime) {
					throw new Error(
						`${gaps.join("; ")}. File the tickets, then pass --filed <pr>=T-###[,T-###] or <pr>=none:"<reason>". A none: counts only when the verdict has no "Filed:" or "Not filed:" line.`,
					);
				}
				problems.push(...gaps, ...unread);
			}
		}

		// An unknown mode asks for the most.
		const trial = machine.mode === "trial" || machine.mode === null;
		const found: ShiftPulls =
			pulls === null
				? { plans: undefined, tickets: [] }
				: judged(
						machine.shiftId,
						machine.tickets.map((t) => t.id),
						pulls,
						deps,
						() => {
							if (issues === null) {
								throw new ReadError("the issues couldn't be listed");
							}
							return filableIds(issues.list, dir);
						},
						print,
					);
		const needs = needsOfAlex(found, {
			trial,
			asks: asked.needs,
			securityFinding: findings.count,
		});
		const record: ShiftRecord = {
			...machine,
			securityFinding: findings.count,
			mergeOrder: trial ? mergeable(found).map((pr) => pr.number) : [],
			needs,
			asks: asked.asks,
			filed,
		};

		let body = earlier?.body ?? PROSE;
		body = withLines(
			body,
			"Unfinished and next command",
			["- Not ready: ", "- Waiting on the plans: ", "- Not merged yet: "],
			unfinishedLines(found, trial),
		);
		body = withLines(
			body,
			"Problems",
			[
				"- Review findings: ",
				"- Security findings: ",
				SECURITY_UNKNOWN,
				BLOCKED_UNKNOWN,
				SECOND_TRY,
				NO_STATUS,
				"- Asks: ",
			],
			[
				...readProblems,
				...security.problem,
				...unlabelled(issues),
				...asked.problems,
				...(findings.gap ? [`- Security findings: ${findings.gap}`] : []),
				...problems.map((problem) => `- Review findings: ${problem}`),
			],
		);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(
			path,
			formatRecord(record, withForAlex(body, forAlexBlock(needs, trial))),
		);
		print(`RECORD_WRITTEN ${path}`);
		writeTitle(
			"report",
			record.startedAt,
			dir === deps.root ? null : dir,
			issues,
			deps,
			print,
		);
		print(`TELL_ALEX: ${needsSentence(needs.length)}.`);
		return 0;
	} catch (error) {
		print(`RECORD_FAILED: ${fullMessage(error)}`);
		return 1;
	} finally {
		deps.guard.close();
	}
}

/** The ticket author's issues as develop's budget.json has it. */
function developIssues(root: string, repo?: string): ListedIssue[] | null {
	try {
		ticketConfigAt(root, "origin/develop");
	} catch (error) {
		// Where the checkout still says files, they need no develop.
		const local = readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8");
		if (parseBudgetConfig(local).ticketSource === "files") return null;
		throw error;
	}
	return ownIssuesAt(root, "origin/develop", repo);
}

export function realDeps(root: string): WriteDeps {
	return {
		root,
		claudeHomeDir: homedir(),
		now: new Date(),
		sessionId: process.env.CLAUDE_CODE_SESSION_ID,
		pulls: () => listPulls(root),
		...reviewSources(root),
		guard: prChecker(root),
		ownIssues: () => developIssues(root),
		securityTickets: () => developIssues(root, SECURITY_REPO),
		retryWaitMs: 5000,
		developTickets: () =>
			readFilesAtRef(root, "origin/develop", (p) =>
				p.startsWith("Docs/tickets/"),
			),
	};
}

if (isEntryPoint(import.meta.url)) {
	const root = primaryCheckout(resolveRepoRoot());
	process.exitCode = runWriteShiftRecord(process.argv.slice(2), realDeps(root));
}
