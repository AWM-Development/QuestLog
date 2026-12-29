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

// Looser than the picker's parsers: a line it misses would make a ticket ready.
const fieldLines = (body: string, name: string) => [
	...body.matchAll(
		new RegExp(`^[ \\t>*_-]*${name}:[*_]*[ \\t]*(.*)$`, "gim"),
	),
];
const NAME_RE = /\b[TSG]-\d+\b|#\d+\b/g;

/** The open tickets a `Blocked on:` line waits on, or null when it can't be told. */
function waitsOn(
	issue: ListedIssue,
	lines: string[],
	issues: ListedIssue[],
	pulls: () => PullDetails[],
): ListedIssue[] | null {
	const tickets = issues.filter((other) => !isGate(other));
	const byId = (id: string | undefined) => tickets.find((t) => t.id === id);
	const found = new Map<number, ListedIssue>();
	for (const line of lines) {
		const names = line.match(NAME_RE);
		if (!names) return null;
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
	if (fieldLines(body, "Gated on").length > 0) {
		return { unsure: "it has a Gated on line" };
	}
	const blockedOn = fieldLines(body, "Blocked on")
		.map((match) => (match[1] ?? "").trim())
		.filter((line) => !/^none\b/i.test(line));
	if (blockedOn.length > 0) {
		const blockers = waitsOn(issue, blockedOn, issues, pulls);
		return blockers
			? { status: "ready", blockers }
			: { unsure: "can't tell what its Blocked on line names" };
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
