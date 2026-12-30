// The facts for the morning report (Docs/tickets/MORNING_REPORT.md), also used
// by /lineup and /morning-review. Run by `scripts/morning-facts.sh`; prints one
// line of JSON and writes nothing.
//   [--hours <n>]   how far back to look, 24 by default
//
// PR titles and comments are untrusted: only the titles of the account running
// this are passed on, and no comment text at all. Of issues, only the ticket
// author's (`ownIssuesAt`).

import { parseArgs } from "node:util";
import {
	type Need,
	type StoredRecord,
	needsSentence,
	plansBranch,
	readShiftRecords,
	recordBranch,
} from "../../core/src/usage-capture/shift-record.js";
import { type AuditRecord, parseAuditRecord } from "./audit-record.js";
import { isEntryPoint, readFileAtRef, resolveRepoRoot } from "./guard-utils.js";
import {
	BLOCKED_UNKNOWN,
	type ListedIssue,
	NO_STATUS,
	SECURITY_REPO,
	bareTitle,
	isGate,
	listBlocking,
	ownIssuesAt,
} from "./issues.js";
import { prChecker } from "./pr-guard.js";
import {
	type ReviewSources,
	readiness,
	reviewSources,
} from "./pr-readiness.js";
import {
	type PullDetails,
	ReadError,
	commandLines,
	failureReason,
	fullMessage,
	isPrivateId,
	listPulls,
	ticketOf,
} from "./pulls.js";

const BASE = "origin/develop";
const REPO_URL = "https://github.com/AWM-Development/QuestLog";
const BLOB_URL = `${REPO_URL}/blob/develop`;
/** The job name in .github/workflows/e2e-release-check.yml. */
const RELEASE_CHECK = "Real-API E2E Tests";
const DOCS_SHOWN = 3;
const HOUR_MS = 3_600_000;
export const REPORTS_DIR = "Docs/tickets/reports";
export const AUDIT_REPORT_RE = /^quality-audit-(\d{4}-\d\d-\d\d)(-\d+)?\.md$/;
/** Noon Pacific, by when a Sunday morning's audit is over. */
const AUDIT_DUE_UTC_HOUR = 20;
const SHIFT_BRANCH_RE = /^chore\/(shift-(\d{8})T(\d{6})Z-[0-9a-f]+)/;

export interface FactsDeps extends ReviewSources {
	now: Date;
	records: (warn?: (message: string) => void) => StoredRecord[];
	pulls: () => PullDetails[];
	/** The files directly in a folder on develop, those `wanted` by name. */
	developFiles: (
		dir: string,
		wanted?: (name: string) => boolean,
	) => { path: string; content: string }[];
	/** Contents of the ticket files added to develop since then. */
	addedTickets: (since: Date) => string[];
	/** Paths of the reports added to develop since then, the last added first. */
	addedReports?: (since: Date) => string[];
	shiftBranches: () => string[];
	/** The commit `main` points at on origin; where absent, its checks are unknown. */
	mainHead?: () => string;
	/** The ticket author's issues; absent or null where tickets are files. */
	ownIssues?: () => ListedIssue[] | null;
	/** The addresses of the open issues an issue blocks. */
	blocking?: (issueNumber: number) => string[];
	/** The private repo's tickets; absent or null as `ownIssues` is. */
	securityTickets?: () => ListedIssue[] | null;
}

const WAITING = [
	"ready to merge",
	"needs your approval",
	"yours to review: not opened by you",
] as const;
type Waiting = (typeof WAITING)[number];

const clip = (text: string, length: number) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
};

interface Doc {
	id: string;
	title: string;
	content: string;
	url: string;
}

const gateFiles = (deps: FactsDeps): Doc[] =>
	deps.developFiles("Docs/tickets/gated").flatMap(({ path, content }) => {
		const [, id, title = ""] = content.match(/^# (G-\d+) — (.*)$/m) ?? [];
		return id ? [{ id, title, content, url: `${BLOB_URL}/${path}` }] : [];
	});

/** The open gates, by the id the report and `--ask` call them. */
export const gateIssues = (issues: ListedIssue[]): Doc[] =>
	issues
		.filter((issue) => issue.state === "open" && issue.gate !== undefined)
		.map(({ issueNumber, title, body, url }) => ({
			// Not `issue.id`, which gives a gate a ticket's id.
			id: title.match(/^G-\d+\b/)?.[0] ?? `#${issueNumber}`,
			title: bareTitle(title),
			content: body.replaceAll("\r\n", "\n"),
			url,
		}));

function strategyDocs(found: Doc[]) {
	const docs = found
		.map(({ id, title, content, url }) => {
			const rank = content.match(/^Rank:\s*(\d+)/m)?.[1];
			const question = content.match(
				/^Open question:\s*([\s\S]*?)(?=\n\s*\n|\n(?:Blocks|Notes):|$(?![\s\S]))/m,
			)?.[1];
			return {
				id,
				rank: rank === undefined ? null : Number(rank),
				title: clip(title, 100),
				question: clip(question ?? "", 200),
				url,
			};
		})
		.sort(
			(a, b) =>
				(a.rank ?? Number.MAX_SAFE_INTEGER) -
					(b.rank ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
		);
	return {
		top: docs.slice(0, DOCS_SHOWN),
		more: Math.max(0, docs.length - DOCS_SHOWN),
	};
}

type CodeHealth =
	| { unknown: string }
	| (Pick<AuditRecord, "flaky" | "slower" | "unfinished"> & {
			found: number;
			/** Over all audits; null when the issues couldn't be listed. */
			fixed: number | null;
			open: number | null;
			url: string;
	  });

/** The date of the last Sunday whose audit was due inside the window. */
function dueSunday(since: Date, now: Date): string | undefined {
	const due = new Date(now);
	due.setUTCHours(AUDIT_DUE_UTC_HOUR, 0, 0, 0);
	due.setUTCDate(due.getUTCDate() - due.getUTCDay());
	if (due > now) due.setUTCDate(due.getUTCDate() - 7);
	return due >= since ? due.toISOString().slice(0, 10) : undefined;
}

/**
 * The audit whose report landed last inside the window. Null when none did,
 * unless a Sunday's was due and develop has no report for it.
 */
function codeHealthFact(
	deps: FactsDeps,
	since: Date,
	/** Null when they can't be counted. */
	issues: () => ListedIssue[] | null,
): CodeHealth | null {
	const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
	const dateOf = (name: string) => name.match(AUDIT_REPORT_RE)?.[1];
	const landed = deps.addedReports?.(since) ?? [];
	const landedNames = new Set(landed.map(nameOf));
	const sunday = dueSunday(since, deps.now);
	const reports = deps.developFiles(REPORTS_DIR, (name) => {
		const date = dateOf(name);
		return date !== undefined && (landedNames.has(name) || date === sunday);
	});
	const audits: (AuditRecord & { path: string })[] = [];
	for (const { path, content } of reports) {
		if (!landed.includes(path)) continue;
		try {
			audits.push({ ...parseAuditRecord(content, path), path });
		} catch (error) {
			console.error(fullMessage(error));
			return { unknown: `${nameOf(path)} can't be parsed` };
		}
	}
	const newest = audits.sort(
		(a, b) => landed.indexOf(a.path) - landed.indexOf(b.path),
	)[0];
	if (!newest) {
		const missing =
			sunday !== undefined &&
			!reports.some(({ path }) => dateOf(nameOf(path)) === sunday);
		return missing ? { unknown: "Sunday's audit left no report" } : null;
	}
	const ours = issues()?.filter((issue) =>
		/^Found by:\s*quality-audit\b/m.test(issue.body),
	);
	return {
		found: newest.filed.length,
		fixed:
			ours?.filter((i) => i.state === "closed" && i.stateReason === "completed")
				.length ?? null,
		open: ours?.filter((i) => i.state === "open").length ?? null,
		flaky: newest.flaky,
		slower: newest.slower,
		unfinished: newest.unfinished,
		url: `${BLOB_URL}/${newest.path}`,
	};
}

type MainChecks = { url: string; problems: string[] } | { unknown: string };

/**
 * What is wrong with the checks on `main`'s head commit. A failure stands until
 * a later run of its name succeeds: one still going or skipped says nothing.
 * A failed read is told here alone, not in `errors` too.
 */
function mainChecksFact(deps: FactsDeps): MainChecks {
	try {
		if (!deps.mainHead) throw new ReadError("main's head commit wasn't read");
		const sha = deps.mainHead();
		const runs = deps.checks(sha).filter((r) => r.conclusion !== "skipped");
		const latest = new Map(
			runs
				.filter((r) => r.status === "completed")
				// Ids rise with time, so the latest run of a name is set last.
				.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
				.map((r) => [r.name, r.conclusion]),
		);
		const problems = [...latest]
			.filter(([, result]) => result !== "success" && result !== "neutral")
			.map(([name, result]) => `${name}: ${result}`);
		if (!runs.some((r) => r.name === RELEASE_CHECK)) {
			problems.push(`${RELEASE_CHECK}: no run`);
		}
		return { url: `${REPO_URL}/commit/${sha}`, problems };
	} catch (error) {
		console.error(`checks on main: ${fullMessage(error)}`);
		return { unknown: failureReason(error) };
	}
}

/** Reads once; a failure is thrown again to whoever asks. */
function readOnce<T>(read: () => T): () => T {
	try {
		const value = read();
		return () => value;
	} catch (error) {
		return () => {
			throw error;
		};
	}
}

/**
 * The open private tickets whose merged fix no release has taken to `main`,
 * labelled `awaiting-release` or not yet. A labelled one whose PR can't be found
 * counts.
 */
function awaitingRelease(open: ListedIssue[], pulls: PullDetails[]): string[] {
	const merged = pulls.filter((pr) => pr.sameRepo && pr.mergedAt);
	const at = (pr: PullDetails) => Date.parse(pr.mergedAt as string);
	const releases = merged.filter(
		(pr) => pr.head === "develop" && pr.base === "main",
	);
	return open
		.filter((ticket) => {
			const fixed = merged
				.filter((pr) => pr.base === "develop" && ticketOf(pr) === ticket.id)
				.map(at);
			if (fixed.length === 0) return Boolean(ticket.awaitingRelease);
			return !releases.some((pr) => at(pr) > Math.max(...fixed));
		})
		.map((ticket) => ticket.id);
}

const PROSE_CHARS = 3000;

/** A record's text, cut, with the line the report must not miss kept. */
function proseOf(body: string): string {
	const text = body.trim();
	const cut = text.slice(0, PROSE_CHARS);
	const line = text.split("\n").find((l) => l.startsWith(NO_STATUS));
	return line && !cut.split("\n").includes(line) ? `${cut}\n${line}` : cut;
}

/** A P1 held up, or a P0, comes first; a ticket with no label is P1. */
const urgency = ({ priority }: ListedIssue) =>
	priority === "P0" ? 0 : (priority ?? "P1") === "P1" ? 1 : 2;

/** Every open `status:owner` ticket, the most urgent hold-up first. */
function ownerItems(
	issues: ListedIssue[],
	blocking: (issue: ListedIssue) => string[] | null,
): { text: string; url: string }[] {
	const open = issues.filter(
		(issue) => issue.state === "open" && !isGate(issue),
	);
	return open
		.filter((issue) => issue.status === "owner")
		.map((issue) => {
			const urls = blocking(issue);
			const held = open.filter((other) => urls?.includes(other.url));
			const holds =
				urls === null
					? " (what it holds up: unknown)"
					: held.length
						? ` (holds up ${held.map((other) => other.id).join(", ")})`
						: "";
			const title = clip(bareTitle(issue.title), 100);
			return {
				rank: urls === null ? 2 : Math.min(3, ...held.map(urgency)),
				text: `Only you can do ${issue.id}: ${title}${holds}`,
				url: issue.url,
			};
		})
		.sort((a, b) => a.rank - b.rank)
		.map(({ text, url }) => ({ text, url }));
}

/** The one list of what Alex is asked for, so its count and the report agree. */
function needsYouItems({
	shifts,
	pulls,
	ready,
	blockedByPlans,
	waiting,
	decision,
	waitingDocs,
	unreleased,
	owner,
	answered,
	unread,
}: {
	shifts: StoredRecord[];
	/** Null when they couldn't be listed: nothing is struck off. */
	pulls: PullDetails[] | null;
	ready: Set<number>;
	blockedByPlans: (shiftId: string) => boolean;
	waiting: {
		number: number;
		url: string;
		title: string | null;
		waiting: Waiting;
	}[];
	decision: { id: string; title: string; url: string } | undefined;
	waitingDocs: number;
	unreleased: string[];
	owner: { text: string; url: string }[];
	/** Whether an asked id is listed here already, or is known to be answered. */
	answered: (ask: string, unconfirmed: boolean) => boolean;
	/** The issues couldn't be read, so no ask could be checked. */
	unread: boolean;
}): { text: string; url: string | null }[] {
	const items: { text: string; url: string | null }[] = [];
	const listed = new Set<number>();
	// Two shifts in one window may ask the same.
	const asked = new Set<string>();
	const url = (n: number) => pulls?.find((pr) => pr.number === n)?.url ?? null;
	for (const { record } of shifts) {
		// A record from before `needs` still has its merge order.
		const needs: Need[] =
			record.needs ??
			record.mergeOrder.map((pr) => ({ pr, text: `Merge PR #${pr}` }));
		const blocked = blockedByPlans(record.shiftId);
		for (const { pr, text, own, ask, unconfirmed = false } of needs) {
			if (own) {
				const mine = pulls?.find(
					(p) => p.state === "open" && p.head === recordBranch(record.shiftId),
				);
				if (mine) {
					listed.add(mine.number);
					items.push({ text, url: mine.url });
				}
			} else if (pr === null) {
				const isAsk = unconfirmed || record.asks?.includes(text);
				const key = ask ?? (isAsk ? text : undefined);
				if (key !== undefined) {
					const drop = ask !== undefined && answered(ask, unconfirmed);
					if (asked.has(key) || drop) continue;
					asked.add(key);
				}
				const mark = unread && ask !== undefined && !unconfirmed;
				items.push({ text: mark ? `${text} (unconfirmed)` : text, url: null });
			} else {
				listed.add(pr);
				if (pulls === null || (ready.has(pr) && !blocked)) {
					items.push({ text, url: url(pr) });
				}
			}
		}
	}

	// With merging on, what only needs merging is the shift's own job.
	const last = shifts.at(-1)?.record;
	const merging = last !== undefined && last.mode !== "trial";
	for (const pr of waiting) {
		const full = pulls?.find((p) => p.number === pr.number);
		const shiftOwned =
			full !== undefined &&
			(ticketOf(full) !== undefined || full.head.startsWith("chore/shift-"));
		if (listed.has(pr.number)) continue;
		if (merging && shiftOwned && pr.waiting === "ready to merge") continue;
		items.push({
			text: `${pr.title ?? `PR #${pr.number}`}: ${pr.waiting}`,
			url: pr.url,
		});
	}

	if (unreleased.length > 0) {
		items.push({
			text: `Release develop to main: a merged security fix is waiting (${unreleased.join(", ")})`,
			url: null,
		});
	}

	items.push(...owner);

	// The backlog of decisions counts as one thing: the next one.
	if (decision) {
		const more = waitingDocs ? ` (${waitingDocs} more waiting)` : "";
		items.push({
			text: `Decide ${decision.id}: ${decision.title}${more}`,
			url: decision.url,
		});
	}
	return items;
}

export function gatherFacts(
	deps: FactsDeps,
	hours: number,
	{ fetchFailed = false } = {},
) {
	const since = new Date(deps.now.getTime() - hours * HOUR_MS);
	const isRecent = (time: string) => Date.parse(time) >= since.getTime();
	const errors: string[] = [];
	// What "Needs you" can't vouch for.
	const unknown: string[] = [];
	if (fetchFailed) {
		unknown.push("git fetch");
		errors.push("git fetch: failed, so git may be out of date");
	}
	const attempt = <T>(
		what: string,
		fallback: T,
		read: () => T,
		{ needed = true } = {},
	): T => {
		try {
			return read();
		} catch (error) {
			if (needed) unknown.push(what);
			errors.push(`${what}: ${failureReason(error)}`);
			// stdout is the JSON.
			console.error(`${what}: ${fullMessage(error)}`);
			return fallback;
		}
	};

	const me = attempt<string | null>("account", null, deps.me);
	const ignored: string[] = [];
	const allRecords = attempt<StoredRecord[] | null>("shift records", null, () =>
		deps.records((warning) => ignored.push(warning)),
	);
	errors.push(...ignored);
	const recent = (allRecords ?? []).filter((r) => isRecent(r.record.endedAt));
	const listed = attempt<PullDetails[] | null>(
		"pull requests",
		null,
		deps.pulls,
	);
	const pulls = (listed ?? []).filter((pr) => pr.base === "develop");
	const changelogs = attempt(
		"changelog",
		[],
		() => deps.developFiles("Docs/changelog.d"),
		{ needed: false },
	);

	const brief = (pr: PullDetails) => ({
		number: pr.number,
		url: pr.url,
		title: pr.author === me ? clip(pr.title, 120) : null,
	});

	const waiting: (ReturnType<typeof brief> & { waiting: Waiting })[] = [];
	const unfinished: (ReturnType<typeof brief> & { state: string })[] = [];
	const ready = new Set<number>();
	for (const pr of pulls.filter((p) => p.state === "open")) {
		if (pr.draft) {
			unfinished.push({ ...brief(pr), state: "draft" });
			continue;
		}
		if (pr.author !== me || !pr.sameRepo) {
			waiting.push({
				...brief(pr),
				waiting: "yours to review: not opened by you",
			});
			continue;
		}
		const found = attempt(`PR #${pr.number} review or checks`, null, () =>
			readiness(pr, me, deps),
		);
		// "Nothing needs you" can't be said over a PR nobody could check.
		if (found && !found.ready && found.unchecked) {
			unknown.push(`PR #${pr.number} approval`);
		}
		if (found?.ready) {
			ready.add(pr.number);
			waiting.push({
				...brief(pr),
				waiting: found.held ? "needs your approval" : "ready to merge",
			});
		} else {
			unfinished.push({ ...brief(pr), state: found?.reason ?? "unknown" });
		}
	}
	waiting.sort(
		(a, b) => WAITING.indexOf(a.waiting) - WAITING.indexOf(b.waiting),
	);

	const started = new Set(
		recent.flatMap((r) => r.record.tickets.map((t) => t.id)),
	);
	const mergedPulls = pulls.filter(
		(pr) => pr.mergedAt && isRecent(pr.mergedAt),
	);
	const ownBranches = new Set(
		recent.flatMap(({ record: { shiftId } }) => [
			plansBranch(shiftId),
			recordBranch(shiftId),
		]),
	);
	const byShift = (pr: PullDetails) =>
		started.has(ticketOf(pr) ?? "") || ownBranches.has(pr.head);
	// Ticket PRs wait for their shift's plans PR, so it must be ready too.
	const blockedByPlans = (shiftId: string) =>
		pulls.some(
			(pr) =>
				pr.state === "open" &&
				pr.head === plansBranch(shiftId) &&
				!ready.has(pr.number),
		);
	const ownIssues = readOnce(() => deps.ownIssues?.() ?? null);
	const docs = attempt("strategy docs", { top: [], more: 0 }, () => {
		const issues = ownIssues();
		return strategyDocs(issues ? gateIssues(issues) : gateFiles(deps));
	});
	const openedSince = (): string[] => {
		const issues = ownIssues();
		if (!issues) return deps.addedTickets(since);
		return issues
			.filter((issue) => !isGate(issue) && isRecent(issue.createdAt))
			.map((issue) => issue.body);
	};
	const codeHealth = attempt<CodeHealth | null>(
		"code health",
		{ unknown: "the audit reports couldn't be read" },
		() => {
			const health = codeHealthFact(deps, since, () =>
				attempt("audit tickets", null, ownIssues, { needed: false }),
			);
			if (health && "unknown" in health) {
				errors.push(`code health: ${health.unknown}`);
			}
			return health;
		},
		{ needed: false },
	);
	const owner = attempt("tickets only you can do", [], () =>
		ownerItems(ownIssues() ?? [], (issue) =>
			attempt(
				`what ${issue.id} holds up`,
				null,
				() => {
					if (!deps.blocking) throw new ReadError("blockers weren't read");
					return deps.blocking(issue.issueNumber);
				},
				{ needed: false },
			),
		),
	);
	// Already in `errors` if unread; then every ask is kept, and marked.
	let unread = false;
	let askable: ListedIssue[] | null = null;
	try {
		askable = ownIssues();
	} catch {
		unread = true;
	}
	/** Ids another line lists, and the gates still open. */
	const onLists = askable && {
		owners: askable
			.filter((i) => i.state === "open" && !isGate(i) && i.status === "owner")
			.map((i) => i.id),
		gates: gateIssues(askable).map((gate) => gate.id),
	};
	let securityUnknown = "";
	const securityOpen = attempt<ListedIssue[] | null>(
		"security tickets",
		null,
		() => {
			try {
				const all = deps.securityTickets?.() ?? [];
				return all.filter((t) => t.state === "open");
			} catch (error) {
				securityUnknown = failureReason(error);
				throw error;
			}
		},
	);
	const items = needsYouItems({
		shifts: recent,
		pulls: listed === null ? null : pulls,
		ready,
		blockedByPlans,
		waiting,
		decision: docs.top[0],
		waitingDocs: Math.max(0, docs.top.length + docs.more - 1),
		unreleased: awaitingRelease(securityOpen ?? [], listed ?? []),
		owner,
		unread,
		answered: (ask, unconfirmed) =>
			onLists !== null &&
			(ask === docs.top[0]?.id ||
				onLists.owners.includes(ask) ||
				// Taken as open once: closed or relabelled since is an answer.
				(!unconfirmed &&
					(ask.startsWith("T-") || !onLists.gates.includes(ask)))),
	});

	const shipped = (pr: PullDetails) => {
		const id = ticketOf(pr);
		// A private ticket's file is its id in lowercase (TICKET_SPEC.md).
		const name = id && isPrivateId(id) ? id.toLowerCase() : id;
		const entry = changelogs.find((f) => f.path.endsWith(`/${name}.md`));
		return {
			...brief(pr),
			changelog: entry ? clip(entry.content.replace(/^#.*$/gm, ""), 400) : null,
		};
	};

	const unlisted = recent.flatMap(({ record, body }) => {
		const line = body.split("\n").find((l) => l.startsWith(BLOCKED_UNKNOWN));
		if (line === undefined) return [];
		// An older record's line gives no reason.
		const why = line.match(/couldn't be listed(: .*)/)?.[1] ?? "";
		return [
			`blocked tickets: unknown, ${record.shiftId} couldn't list the issues${why}`,
		];
	});
	errors.push(...unlisted);

	const shifts = recent.map(({ path, record, body }) => ({
		file: path,
		...record,
		minutes: Math.round(
			(Date.parse(record.endedAt) - Date.parse(record.startedAt)) / 60_000,
		),
		prose: proseOf(body),
	}));
	const tickets = shifts.flatMap((s) => s.tickets);
	const blocked = tickets
		.filter((t) => t.outcome === "blocked")
		.map((t) => t.id);
	const reverts = [
		...new Set([
			...shifts.flatMap((s) => s.reverts),
			...mergedPulls
				.filter((pr) => pr.sameRepo && /^Revert\b/.test(pr.title))
				.map((pr) => pr.number),
		]),
	];
	// One unknown part makes the sum unknown.
	const total = (values: (number | null)[]) => {
		const known = values.filter((v): v is number => v !== null);
		return known.length && known.length === values.length
			? Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100
			: null;
	};
	const recorded = new Set((allRecords ?? []).map((r) => r.record.shiftId));
	const mergeOrder = shifts.flatMap((s) => {
		// With no list of PRs, nothing can be struck off.
		if (listed === null) return s.mergeOrder;
		return blockedByPlans(s.shiftId)
			? []
			: s.mergeOrder.filter((n) => ready.has(n));
	});

	return {
		generatedAt: deps.now.toISOString(),
		since: since.toISOString(),
		noRecord: allRecords !== null && shifts.length === 0,
		// Unread records can't show that a shift has none.
		shiftsWithoutRecord: (allRecords === null
			? []
			: attempt("shift branches", [], deps.shiftBranches, { needed: false })
		).filter((branch) => {
			const [, id, day, time] = branch.match(SHIFT_BRANCH_RE) ?? [];
			if (!id || recorded.has(id)) return false;
			if (ignored.some((warning) => warning.includes(id))) return false;
			return isRecent(
				`${day}T${time}Z`.replace(
					/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/,
					"$1-$2-$3T$4:$5:$6",
				),
			);
		}),
		shifts,
		needsYou: {
			opening: !unknown.length
				? needsSentence(items.length)
				: items.length
					? `At least ${needsSentence(items.length)}`
					: "Could not check what needs you",
			items,
			unknown,
			mergeOrder: [...new Set(mergeOrder)],
			strategyDocs: docs,
			pullRequests: waiting,
		},
		merged: mergedPulls.filter(byShift).map(shipped),
		mergedByDay: mergedPulls.filter((pr) => !byShift(pr)).map(shipped),
		unfinished,
		codeHealth,
		problems: {
			reverts,
			// Null is unknown, never "none".
			blocked: unlisted.length && !blocked.length ? null : blocked,
			mainChecks: mainChecksFact(deps),
		},
		// Null is a finding that couldn't be counted, not none.
		securityFinding: shifts.some(
			(s) => s.securityFinding !== false && s.securityFinding !== 0,
		),
		securityTickets: securityOpen
			? { open: securityOpen.length }
			: { unknown: securityUnknown },
		numbers: {
			shifts: shifts.filter((s) => s.started).length,
			ticketsStarted: tickets.length,
			ticketsMerged: new Set(
				mergedPulls.map(ticketOf).filter((id) => started.has(id ?? "")),
			).size,
			minutes: total(shifts.map((s) => s.minutes)),
			spentUsd: total(shifts.map((s) => s.spentUsd)),
			capUsd: total(shifts.map((s) => s.capUsd)),
			reverts: reverts.length,
			bugsFiled: attempt(
				"bug tickets",
				null,
				() =>
					openedSince().filter((content) =>
						/^Self-filed:\s*bug\b/m.test(content),
					),
				{ needed: false },
			)?.length,
		},
		errors,
	};
}

/** Returns the exit code. */
export function runMorningFacts(
	argv: string[],
	deps: FactsDeps,
	print: (line: string) => void = console.log,
): number {
	try {
		const { values } = parseArgs({
			args: argv,
			options: {
				hours: { type: "string", default: "24" },
				"fetch-failed": { type: "boolean", default: false },
			},
		});
		const hours = Number(values.hours);
		if (!(hours > 0)) throw new Error("--hours must be a positive number");
		const fetchFailed = values["fetch-failed"] === true;
		print(JSON.stringify(gatherFacts(deps, hours, { fetchFailed })));
		return 0;
	} catch (error) {
		print(`FACTS_FAILED: ${fullMessage(error)}`);
		return 1;
	} finally {
		deps.guard.close();
	}
}

export function realDeps(repoRoot: string): FactsDeps {
	const run = commandLines(repoRoot);
	const read = (path: string) => readFileAtRef(repoRoot, BASE, path) ?? "";
	// The last added first, as `git log` lists commits.
	const addedSince = (since: Date, ...dirs: string[]) =>
		run("git", [
			"log",
			BASE,
			`--since=${since.toISOString()}`,
			"--diff-filter=A",
			"--name-only",
			"--format=",
			"--",
			...dirs,
		]);
	return {
		now: new Date(),
		records: (warn) => readShiftRecords(repoRoot, warn),
		pulls: () => listPulls(repoRoot),
		...reviewSources(repoRoot),
		guard: prChecker(repoRoot),
		developFiles: (dir, wanted = () => true) =>
			run("git", ["ls-tree", BASE, `${dir}/`])
				.map((line) => line.match(/^\d+ blob \S+\t(.*)$/)?.[1])
				.filter((path): path is string => Boolean(path))
				.filter((path) => wanted(path.slice(path.lastIndexOf("/") + 1)))
				.map((path) => ({ path, content: read(path) })),
		addedTickets: (since) =>
			addedSince(since, "Docs/tickets/queue", "Docs/tickets/backlog").map(read),
		addedReports: (since) => addedSince(since, REPORTS_DIR),
		ownIssues: () => ownIssuesAt(repoRoot, BASE),
		securityTickets: () => ownIssuesAt(repoRoot, BASE, SECURITY_REPO),
		blocking: (issueNumber) => listBlocking(repoRoot, issueNumber),
		mainHead: () => {
			const [line] = run("git", ["ls-remote", "origin", "refs/heads/main"]);
			if (!line) throw new ReadError("origin has no main");
			return line.split("\t")[0] as string;
		},
		shiftBranches: () =>
			run("git", ["ls-remote", "--heads", "origin", "chore/shift-*"]).map(
				(line) => line.replace(/^.*refs\/heads\//, ""),
			),
	};
}

if (isEntryPoint(import.meta.url)) {
	process.exitCode = runMorningFacts(
		process.argv.slice(2),
		realDeps(resolveRepoRoot()),
	);
}
