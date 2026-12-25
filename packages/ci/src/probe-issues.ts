// Says whether this session may call the issue endpoints `issues.ts` reads.
// Run by `scripts/probe-issues.sh`; it writes nothing.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBudgetConfig } from "../../core/src/usage-capture/budget-guard.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import { listBlockers, listIssueTickets } from "./issues.js";
import { listPulls } from "./pulls.js";

function probe<T>(
	print: (line: string) => void,
	what: string,
	read: () => T[],
	noun: string,
): T[] {
	try {
		const found = read();
		print(`${what}: allowed (HTTP 200), ${found.length} ${noun}(s)`);
		return found;
	} catch (error) {
		const { stderr, message } = error as Error & { stderr?: string };
		const reason = (stderr || message).trim().split("\n")[0] ?? "";
		const status = reason.match(/HTTP (\d{3})/)?.[1];
		print(
			`${what}: refused (${status ? `HTTP ${status}` : "no HTTP status"}): ${reason}`,
		);
		return [];
	}
}

export function probeIssues(
	repoRoot: string,
	print: (line: string) => void,
): void {
	const { ticketSource, ticketAuthor } = parseBudgetConfig(
		readFileSync(join(repoRoot, "Docs/tickets/budget.json"), "utf-8"),
	);
	print(
		`budget.json: ticketSource ${ticketSource}, ticketAuthor ${ticketAuthor}`,
	);
	const tickets = probe(
		print,
		"list issues",
		() => listIssueTickets(repoRoot),
		"ticket",
	);
	// Issues and pull requests share one numbering, and the dependency endpoint
	// answers for either, so it can be probed before any issue exists.
	let pulls: { number: number }[] = [];
	try {
		pulls = listPulls(repoRoot);
	} catch {
		// The ticket numbers will have to do.
	}
	const newest = Math.max(
		0,
		...tickets.map((t) => t.issueNumber),
		...pulls.map((p) => p.number),
	);
	if (newest === 0) {
		print("dependencies: not probed, no issue or pull request number");
		return;
	}
	probe(
		print,
		`dependencies of #${newest}`,
		() => listBlockers(repoRoot, newest),
		"blocker",
	);
}

if (isEntryPoint(import.meta.url)) {
	probeIssues(resolveRepoRoot(), console.log);
}
