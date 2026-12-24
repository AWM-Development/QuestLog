import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UsageArtifact } from "./artifact.js";
import { listSessionTranscripts } from "./capture-usage.js";
import { computeCost, ratesForModel } from "./pricing.js";
import {
	BUDGET_MODES,
	type BudgetMode,
	type ShiftFile,
	findShiftFile,
	readShiftFile,
} from "./shift-file.js";
import { type MessageUsage, collectMessageUsage } from "./usage-summary.js";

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
	modes: Record<BudgetMode, ModeLimits>;
}

const MAX_LANES = 3;
const HOUR_MS = 3_600_000;

export function parseBudgetConfig(raw: string): BudgetConfig {
	try {
		const config = JSON.parse(raw) as BudgetConfig;
		if (typeof config.trialsPassed !== "boolean") {
			throw new Error("trialsPassed must be true or false");
		}
		if (Number.isNaN(Date.parse(config.holidayUntil))) {
			throw new Error("holidayUntil must be an ISO date");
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

export function resolveMode(config: BudgetConfig, now: Date): BudgetMode {
	if (!config.trialsPassed) return "trial";
	return now.getTime() < Date.parse(config.holidayUntil) ? "holiday" : "normal";
}

/** Whether earlier shifts leave room for this one: null if so, else why not. Only artifacts carrying both `captured_at` and `shift_id` count. */
export function checkBudget({
	costReportsDir,
	limits,
	now,
	currentShiftId,
}: {
	costReportsDir: string;
	limits: ModeLimits;
	now: Date;
	currentShiftId?: string;
}): string | null {
	const firstCapture = new Map<string, number>();
	let lastCapture: number | null = null;

	const files = existsSync(costReportsDir) ? readdirSync(costReportsDir) : [];
	for (const file of files.filter((f) => f.endsWith(".usage.json"))) {
		const { shift_id: id, captured_at } = JSON.parse(
			readFileSync(join(costReportsDir, file), "utf-8"),
		) as UsageArtifact;
		const at = Date.parse(captured_at ?? "");
		if (!id || id === currentShiftId || Number.isNaN(at)) continue;

		firstCapture.set(id, Math.min(at, firstCapture.get(id) ?? at));
		lastCapture = Math.max(at, lastCapture ?? at);
	}

	const recent = [...firstCapture.values()].filter(
		(at) => now.getTime() - at < 24 * HOUR_MS,
	).length;
	if (recent >= limits.shiftsPerDay) {
		return `already ran ${recent} shifts in the last 24h (cap ${limits.shiftsPerDay})`;
	}
	if (
		lastCapture !== null &&
		now.getTime() - lastCapture < limits.minHoursBetweenShifts * HOUR_MS
	) {
		return `last shift was less than ${limits.minHoursBetweenShifts}h ago (${new Date(lastCapture).toISOString()})`;
	}
	return null;
}

/** Spend since the shift started, across the orchestrator and all its subagents. Models with no known price are reported, not estimated. */
export function shiftSpend({
	shift,
	claudeHomeDir,
	now,
}: {
	shift: ShiftFile;
	claudeHomeDir: string;
	now: Date;
}): { spentUsd: number; unpricedModels: string[] } {
	const messages = new Map<string, MessageUsage>();
	for (const path of listSessionTranscripts(claudeHomeDir, shift.sessionId)) {
		collectMessageUsage(readFileSync(path, "utf-8"), messages);
	}

	const startedAt = Date.parse(shift.startedAt);
	const unpriced = new Set<string>();
	let spentUsd = 0;
	for (const { tokens, model, timestamp } of messages.values()) {
		// An undated message counts: over-reporting is the safe direction.
		if (timestamp !== null && timestamp < startedAt) continue;

		const rates = ratesForModel(model ?? "", now);
		if (rates) spentUsd += computeCost(tokens, rates);
		else if (Object.values(tokens).some((n) => n > 0)) {
			unpriced.add(model ?? "unknown");
		}
	}
	return { spentUsd, unpricedModels: [...unpriced].sort() };
}

function evaluate(
	projectDir: string,
	claudeHomeDir: string,
	now: Date,
): { ok: boolean; line: string } {
	const stop = (reason: string) => ({
		ok: false,
		line: `BUDGET_EXHAUSTED: ${reason}`,
	});

	const config = parseBudgetConfig(
		readFileSync(join(projectDir, "Docs/tickets/budget.json"), "utf-8"),
	);
	const shiftPath = findShiftFile(projectDir);
	const shift = shiftPath === null ? null : readShiftFile(shiftPath);
	// A shift keeps the mode it started in, even across the holiday cutoff.
	const mode = resolveMode(config, shift ? new Date(shift.startedAt) : now);
	const limits = config.modes[mode];

	if (shift && now.getTime() > Date.parse(shift.deadline)) {
		return stop(`shift ${shift.shiftId} is past its deadline`);
	}
	const tooSoon = checkBudget({
		costReportsDir: join(projectDir, "Docs/tickets/cost-reports"),
		limits,
		now,
		currentShiftId: shift?.shiftId,
	});
	if (tooSoon) return stop(tooSoon);

	const { spentUsd, unpricedModels } = shift
		? shiftSpend({ shift, claudeHomeDir, now })
		: { spentUsd: 0, unpricedModels: [] };
	const tickets = shift?.ticketsStarted.length ?? 0;
	if (unpricedModels.length > 0) {
		return stop(`no price for model ${unpricedModels.join(", ")}`);
	}
	if (spentUsd >= limits.usdCap) {
		return stop(`spent ${spentUsd.toFixed(2)} of ${limits.usdCap} USD`);
	}
	if (tickets >= limits.ticketCap) {
		return stop(
			`started ${tickets} of ${limits.ticketCap} tickets, start no more`,
		);
	}
	return {
		ok: true,
		line: `BUDGET_OK ${spentUsd.toFixed(2)}/${limits.usdCap} USD, ${tickets}/${limits.ticketCap} tickets, mode ${mode}`,
	};
}

/** Prints the verdict and returns the exit code. Anything that can't be read stops the shift. */
export function runBudgetCheckCli(
	{
		projectDir,
		claudeHomeDir,
		now,
	}: { projectDir: string; claudeHomeDir: string; now: Date },
	print: (line: string) => void = console.log,
): number {
	try {
		const { ok, line } = evaluate(projectDir, claudeHomeDir, now);
		print(line);
		return ok ? 0 : 1;
	} catch (error) {
		print(`BUDGET_EXHAUSTED: ${(error as Error).message}`);
		return 1;
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	process.exitCode = runBudgetCheckCli({
		// Not cwd: `pnpm --filter` runs this from packages/core.
		projectDir:
			process.env.CLAUDE_PROJECT_DIR ??
			fileURLToPath(new URL("../../../../", import.meta.url)).replace(
				/\/$/,
				"",
			),
		claudeHomeDir: homedir(),
		now: new Date(),
	});
}
