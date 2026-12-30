// Gives a `status:` label to the open tickets that have none, from their body
// alone (Docs/tickets/TICKET_SPEC.md § "Tickets as GitHub issues"). Run by
// `scripts/start-shift.sh` once a shift has started. This repo's issues only.
// It prints one line a ticket and never quotes a body; a failure is printed,
// and the shift goes on.

import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import {
	type ListedIssue,
	isGate,
	listBlockers,
	ownIssuesAt,
} from "./issues.js";
import {
	type PullDetails,
	commandLines,
	failureReason,
	listPulls,
	ticketOf,
} from "./pulls.js";

export interface RepairDeps {
	/** The ticket author's issues; null where tickets are files. */
	issues: () => ListedIssue[] | null;
	pulls: () => PullDetails[];
	/** The ids of the issues this one is already blocked by. */
	blockers: (issueNumber: number) => string[];
	addBlocker: (issueNumber: number, blocker: number) => void;
	addLabel: (issueNumber: number, label: string) => void;
}

type Verdict =
	| { status: "owner" }
	| { status: "ready"; blockers: ListedIssue[] }
	| { unsure: string };

// The two fields are looked for in the raw body, and a `Blocked on:` line is
// acted on only in the exact forms below: a wrong `ready` runs a ticket.
// Between the two words of a field's name: spaces, markup, entities, tags.
const BETWEEN = "(?:&[#a-z0-9]+;|<[^<>]*>|[^a-z0-9<&])+";
const GATED_RE = new RegExp(`(?<![a-z0-9])gated${BETWEEN}on(?![a-z0-9])`, "i");
const BLOCKED_RE = new RegExp(
	`(?<![a-z0-9])blocked${BETWEEN}on(?![a-z0-9])`,
	"gi",
);
const FIELD = "blocked on:";
/** What `TICKET_SPEC.md` puts after the ids. */
const SUFFIXES = ["", "both ", "all "].map(
	(word) => ` — must ${word}be merged into develop first`,
);
const ID_RE = /^(?:[TSG]-\d+|#\d+)$/;
/** A line after it that can't be its continuation: blank, a heading, a field. */
const NEW_BLOCK_RE = /^(?:\s*$|#|[A-Z][A-Za-z -]*(?:\([^)]*\))?:)/;
const LIST_ITEM_RE = /^(?:[-*+]|\d+\.)/;

/** A line without the markdown markers it starts with, or any emphasis. */
function unmarked(line: string): string {
	const text = line.replace(/[*_`]/g, "");
	let start = 0;
	while (start < text.length && " \t>#-+".includes(text.charAt(start))) start++;
	return text.slice(start).replace(/^(?:\d+\.|\[[ x]\])[ \t]*/, "");
}

/** The names in `T-1, PR #2 and T-3`, or null for anything else. */
function idList(value: string): string[] | null {
	const words = value.replaceAll(",", " , ").split(/\s+/).filter(Boolean);
	const names: string[] = [];
	let at = 0;
	for (;;) {
		if (words[at] === "PR" && words[at + 1]?.startsWith("#")) at++;
		const name = words[at++];
		if (name === undefined || !ID_RE.test(name)) return null;
		names.push(name);
		if (at === words.length) return names;
		const comma = words[at] === ",";
		if (comma) at++;
		if (words[at] === "and") at++;
		else if (!comma) return null;
	}
}

/** The names a `Blocked on:` line gives, or null for a line in no known form. */
function namesOn(line: string): string[] | null {
	const text = unmarked(line);
	if (!text.toLowerCase().startsWith(FIELD)) return null;
	let value = text.slice(FIELD.length).split(/\s+/).filter(Boolean).join(" ");
	if (value.endsWith(".")) value = value.slice(0, -1);
	if (value.toLowerCase() === "none") return [];
	const suffix = SUFFIXES.find((end) => value.endsWith(end));
	return idList(suffix ? value.slice(0, -suffix.length) : value);
}

/** What the body waits on, or null when a mention of the field can't be read. */
function blockedNames(body: string): string[] | null {
	const lines = body.split("\n");
	const names: string[] = [];
	let read = 0;
	for (const [i, line] of lines.entries()) {
		const found = namesOn(line);
		if (found === null) continue;
		if (!NEW_BLOCK_RE.test(lines[i + 1] ?? "")) return null;
		let next = i + 1;
		while (next < lines.length && !lines[next]?.trim()) next++;
		const after = lines[next]?.trim() ?? "";
		// A list further down may carry the field on.
		if (LIST_ITEM_RE.test(after) && /\b[TSG]-\d+|#\d+/.test(after)) {
			return null;
		}
		read++;
		names.push(...found);
	}
	// A heading over a list, a table or a sentence is a mention no line accounts for.
	return read === (body.match(BLOCKED_RE)?.length ?? 0) ? names : null;
}

/** The open tickets a `Blocked on:` line waits on, or null when it can't be told. */
function waitsOn(
	issue: ListedIssue,
	names: string[],
	issues: ListedIssue[],
	pulls: () => PullDetails[],
): ListedIssue[] | null {
	const tickets = issues.filter((other) => !isGate(other));
	const byId = (id: string | undefined) => tickets.find((t) => t.id === id);
	const found = new Map<number, ListedIssue>();
	for (const name of names) {
		let target: ListedIssue | undefined;
		if (name.startsWith("#")) {
			const number = Number(name.slice(1));
			const pr = pulls().find((p) => p.number === number);
			if (pr && !pr.sameRepo) return null;
			if (pr?.mergedAt) continue;
			target = pr
				? byId(ticketOf(pr))
				: tickets.find((t) => t.issueNumber === number);
		} else {
			target = byId(name);
		}
		if (!target || target.issueNumber === issue.issueNumber) return null;
		if (target.state === "open") found.set(target.issueNumber, target);
	}
	return [...found.values()];
}

function judge(
	issue: ListedIssue,
	issues: ListedIssue[],
	pulls: () => PullDetails[],
): Verdict {
	const body = issue.body.replace(/\r\n/g, "\n");
	const banner = body.includes("NOT ELIGIBLE FOR AUTONOMOUS");
	if (banner && body.includes("Only Alex")) return { status: "owner" };
	if (banner) return { unsure: "not eligible for unattended runs" };
	if (GATED_RE.test(body)) return { unsure: "it mentions Gated on" };
	const names = blockedNames(body);
	const unread = { unsure: "can't tell what its Blocked on names" };
	if (names === null) return unread;
	if (names.length > 0) {
		const blockers = waitsOn(issue, names, issues, pulls);
		return blockers ? { status: "ready", blockers } : unread;
	}
	const complete =
		/^Branch:/m.test(body) &&
		/^Scope:/m.test(body) &&
		body.includes("Exit condition");
	return complete
		? { status: "ready", blockers: [] }
		: { unsure: "not a complete ticket" };
}

function repaired(
	issue: ListedIssue,
	issues: ListedIssue[],
	pulls: () => PullDetails[],
	deps: RepairDeps,
): string {
	const verdict = judge(issue, issues, pulls);
	if ("unsure" in verdict) return `no change: ${verdict.unsure}`;
	const number = issue.issueNumber;
	let waiting = "";
	if (verdict.status === "ready" && verdict.blockers.length > 0) {
		const had = new Set(deps.blockers(number));
		// Every dependency before the label: a ready ticket without one would run.
		for (const blocker of verdict.blockers) {
			if (!had.has(blocker.id)) deps.addBlocker(number, blocker.issueNumber);
		}
		waiting = `, blocked by ${verdict.blockers.map((b) => b.id).join(", ")}`;
	}
	deps.addLabel(number, `status:${verdict.status}`);
	return `status:${verdict.status}${waiting}`;
}

export function repairStatus(
	deps: RepairDeps,
	print: (line: string) => void = console.log,
): void {
	try {
		const issues = deps.issues() ?? [];
		let listed: PullDetails[] | undefined;
		const pulls = () => {
			listed ??= deps.pulls();
			return listed;
		};
		const unlabelled = issues.filter(
			(i) => i.state === "open" && i.status === undefined && !isGate(i),
		);
		for (const issue of unlabelled) {
			let outcome: string;
			try {
				outcome = repaired(issue, issues, pulls, deps);
			} catch (error) {
				outcome = `failed: ${failureReason(error)}`;
			}
			print(`repair  ${issue.id}  ${outcome}`);
		}
	} catch (error) {
		print(`repair  failed: ${failureReason(error)}`);
	}
}

export function realDeps(repoRoot: string): RepairDeps {
	const run = commandLines(repoRoot);
	const issuePath = (n: number) => `repos/{owner}/{repo}/issues/${n}`;
	return {
		issues: () => ownIssuesAt(repoRoot, "origin/develop"),
		pulls: () => listPulls(repoRoot),
		blockers: (n) => listBlockers(repoRoot, n),
		addBlocker: (n, blocker) => {
			// The call takes the blocker's database id, not its number.
			const [id = ""] = run("gh", ["api", issuePath(blocker), "--jq", ".id"]);
			run("gh", [
				"api",
				`${issuePath(n)}/dependencies/blocked_by`,
				"-F",
				`issue_id=${id}`,
			]);
		},
		addLabel: (n, label) => {
			run("gh", ["api", `${issuePath(n)}/labels`, "-f", `labels[]=${label}`]);
		},
	};
}

if (isEntryPoint(import.meta.url)) {
	repairStatus(realDeps(resolveRepoRoot()));
}
