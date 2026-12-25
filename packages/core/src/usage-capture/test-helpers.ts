import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const real = join(import.meta.dirname, "../../../../Docs/tickets/budget.json");

/** The repo's own limits in trial mode, whichever mode the repo is in now. */
export function writeTrialBudget(root: string): void {
	const budget = JSON.parse(readFileSync(real, "utf-8"));
	writeFileSync(
		join(root, "Docs/tickets/budget.json"),
		JSON.stringify({ ...budget, trialsPassed: false }),
	);
}
