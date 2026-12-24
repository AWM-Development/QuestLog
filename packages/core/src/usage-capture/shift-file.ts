import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const BUDGET_MODES = ["trial", "holiday", "normal"] as const;
export type BudgetMode = (typeof BUDGET_MODES)[number];

/** `tmp/shift.json`: written by the shift loop at the start of a shift, removed when it ends. */
export interface ShiftFile {
	shiftId: string;
	/** The orchestrator's Claude Code session id. */
	sessionId: string;
	startedAt: string;
	deadline: string;
	mode: BudgetMode;
	ticketsStarted: string[];
}

/** The shift file lives in the primary checkout, so a `tmp/worktrees/*` directory falls back to it. */
export function findShiftFile(projectDir: string): string | null {
	const roots = [projectDir, projectDir.replace(/\/tmp\/worktrees\/.*$/, "")];
	for (const root of roots) {
		const path = join(root, "tmp", "shift.json");
		if (existsSync(path)) return path;
	}
	return null;
}

export function readShiftFile(path: string): ShiftFile {
	try {
		const shift = JSON.parse(readFileSync(path, "utf-8")) as ShiftFile;
		const valid =
			[shift.shiftId, shift.sessionId].every(
				(v) => typeof v === "string" && v !== "",
			) &&
			[shift.startedAt, shift.deadline].every(
				(v) => !Number.isNaN(Date.parse(v)),
			) &&
			BUDGET_MODES.includes(shift.mode) &&
			Array.isArray(shift.ticketsStarted) &&
			shift.ticketsStarted.every((v) => typeof v === "string");
		if (!valid) throw new Error("a field is missing or has the wrong type");
		return shift;
	} catch (error) {
		throw new Error(`bad shift.json (${path}): ${(error as Error).message}`);
	}
}
