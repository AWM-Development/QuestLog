// Says whether this session may call the issue endpoints `issues.ts` reads.
// Run by `scripts/probe-issues.sh`; it writes nothing.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBudgetConfig } from "../../core/src/usage-capture/budget-guard.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import { listBlockers, listIssueTickets } from "./issues.js";
import { listPulls } from "./pulls.js";

/** `noun` prints a line on success too. Only a 4xx from `gh` is GitHub refusing. */
function attempt<T>(
	print: (line: string) => void,
	what: string,
	read: () => T[],
	noun?: string,
): { found: T[]; failed: boolean } {
	try {
		const found = read();
		if (noun) {
			print(`${what}: allowed (HTTP 200), ${found.length} ${noun}(s)`);
		}
		return { found, failed: false };
	} catch (error) {
		const { stderr, message } = error as Error & { stderr?: string };
		const reason = (stderr || message).trim().split("\n")[0] ?? "";
		const status = stderr?.match(/\(HTTP (4\d\d)\)/)?.[1];
		const verdict = status ? `refused (HTTP ${status})` : "error";
		print(`${what}: ${verdict}: ${reason}`);
		return { found: [], failed: !status };
	}
}

/** Returns the exit code: a refusal is a result, an error is not. */
export function probeIssues(
	repoRoot: string,
	print: (line: string) => void,
): number {
	const { ticketSource, ticketAuthor } = parseBudgetConfig(
		readFileSync(join(repoRoot, "Docs/tickets/budget.json"), "utf-8"),
	);
	print(
		`budget.json: ticketSource ${ticketSource}, ticketAuthor ${ticketAuthor}`,
	);
	const list = attempt(
		print,
		"list issues",
		() => listIssueTickets(repoRoot),
		"ticket",
	);
	// Issues and pull requests share one numbering, and the dependency endpoint
	// answers for either, so it can be probed before any issue exists.
	const pulls = attempt(print, "list pulls", () => listPulls(repoRoot));
	const newest = Math.max(
		0,
		...list.found.map((t) => t.issueNumber),
		...pulls.found.map((p) => p.number),
	);
	let failed = list.failed || pulls.failed;
	if (newest === 0) {
		print("dependencies: not probed, no issue or pull request number");
	} else {
		const blockers = attempt(
			print,
			`dependencies of #${newest}`,
			() => listBlockers(repoRoot, newest),
			"blocker",
		);
		failed ||= blockers.failed;
	}
	return failed ? 1 : 0;
}

if (isEntryPoint(import.meta.url)) {
	process.exitCode = probeIssues(resolveRepoRoot(), console.log);
}
