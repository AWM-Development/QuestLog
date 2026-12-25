import { BUDGET_MODES, type BudgetMode } from "./shift-file.js";

// Apart from `budget-guard.ts` so the server can import it: see `Docs/implementation-notes.d/T-251.md`.

export interface ModeLimits {
	lanes: number;
	usdCap: number;
	ticketCap: number;
	shiftsPerDay: number;
	minHoursBetweenShifts: number;
}

export interface BudgetConfig {
	trialsPassed: boolean;
	holidayUntil: string;
	/** Where the picker reads tickets from (G-059). */
	ticketSource: "files" | "issues";
	/** Only this login's issues are to count as tickets. */
	ticketAuthor: string;
	modes: Record<BudgetMode, ModeLimits>;
}

const MAX_LANES = 3;

export function parseBudgetConfig(raw: string): BudgetConfig {
	try {
		const config = JSON.parse(raw) as BudgetConfig;
		if (typeof config.trialsPassed !== "boolean") {
			throw new Error("trialsPassed must be true or false");
		}
		if (Number.isNaN(Date.parse(config.holidayUntil))) {
			throw new Error("holidayUntil must be an ISO date");
		}
		if (config.ticketSource !== "files" && config.ticketSource !== "issues") {
			throw new Error('ticketSource must be "files" or "issues"');
		}
		if (typeof config.ticketAuthor !== "string" || !config.ticketAuthor) {
			throw new Error("ticketAuthor must be a login");
		}
		for (const mode of BUDGET_MODES) {
			for (const key of [
				"lanes",
				"usdCap",
				"ticketCap",
				"shiftsPerDay",
				"minHoursBetweenShifts",
			] as const) {
				const value = config.modes?.[mode]?.[key];
				if (!Number.isFinite(value) || (value as number) <= 0) {
					throw new Error(`modes.${mode}.${key} must be a positive number`);
				}
			}
			if (config.modes[mode].lanes > MAX_LANES) {
				throw new Error(`modes.${mode}.lanes must be at most ${MAX_LANES}`);
			}
		}
		return config;
	} catch (error) {
		throw new Error(`bad budget.json: ${(error as Error).message}`);
	}
}
