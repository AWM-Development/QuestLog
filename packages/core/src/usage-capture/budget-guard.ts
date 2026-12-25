import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listSessionTranscripts } from "./capture-usage.js";
import {
	BUDGET_MODES,
	type BudgetMode,
	type ShiftFile,
	findShiftFile,
	primaryCheckout,
	readShiftFile,
	readStartedShifts,
} from "./shift-file.js";
import { type ShiftRecord, readShiftRecords } from "./shift-record.js";
import {
	type MessageUsage,
	collectMessageUsage,
	unpricedModels,
} from "./usage-summary.js";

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
	/** Where the picker will read tickets from (G-059); nothing switches on it yet. */
	ticketSource: "files" | "issues";
	/** Only this login's issues are to count as tickets. */
	ticketAuthor: string;
	modes: Record<BudgetMode, ModeLimits>;
}

const MAX_LANES = 3;
const HOUR_MS = 3_600_000;
/** Ends the one stop line under which work in flight may still be reviewed. */
export const TICKET_CAP_REASON = "start no more";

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

export function resolveMode(config: BudgetConfig, now: Date): BudgetMode {
	if (!config.trialsPassed) return "trial";
	return now.getTime() < Date.parse(config.holidayUntil) ? "holiday" : "normal";
}

/** Whether earlier shifts leave room for this one: null if so, else why not. */
export function checkBudget({
	records,
	limits,
	now,
	currentShiftId,
}: {
	records: Pick<ShiftRecord, "shiftId" | "started" | "startedAt" | "endedAt">[];
	limits: ModeLimits;
	now: Date;
	currentShiftId?: string;
}): string | null {
	const earlier = records.filter(
		(r) => r.started && r.shiftId !== currentShiftId,
	);
	const recent = earlier.filter(
		(r) => now.getTime() - Date.parse(r.startedAt) < 24 * HOUR_MS,
	).length;
	if (recent >= limits.shiftsPerDay) {
		return `already ran ${recent} shifts in the last 24h (cap ${limits.shiftsPerDay})`;
	}
	const lastEnd = Math.max(...earlier.map((r) => Date.parse(r.endedAt)));
	if (now.getTime() - lastEnd < limits.minHoursBetweenShifts * HOUR_MS) {
		return `last shift was less than ${limits.minHoursBetweenShifts}h ago (${new Date(lastEnd).toISOString()})`;
	}
	return null;
}

/** The ticket an agent was launched for: the routine starts its prompt `Ticket T-###:`. */
function launchedFor(transcript: string): string | null {
	for (const line of transcript.split("\n")) {
		if (!line.includes('"user"')) continue;
		try {
			const entry = JSON.parse(line);
			if (entry.type !== "user") continue;
			const { content } = entry.message;
			const text = typeof content === "string" ? content : content?.[0]?.text;
			return String(text ?? "").match(/^Ticket (T-\d+):/)?.[1] ?? null;
		} catch {
			return null;
		}
	}
	return null;
}

/** Spend since the shift started, across the orchestrator and all its subagents. Models with no known price are reported, not estimated. */
export function shiftSpend({
	shift,
	claudeHomeDir,
}: {
	shift: ShiftFile;
	claudeHomeDir: string;
}): {
	spentUsd: number;
	unpricedModels: string[];
	/** Only the agents launched with `Ticket T-###:`; the rest of the spend isn't split. */
	byTicket: Map<string, number>;
	/** Tickets whose figure leaves out a model with no price. */
	unpricedTickets: Set<string>;
} {
	const messages = new Map<string, MessageUsage>();
	const ticketOfMessage = new Map<string, string>();
	for (const path of listSessionTranscripts(claudeHomeDir, shift.sessionId)) {
		const content = readFileSync(path, "utf-8");
		const known = messages.size;
		collectMessageUsage(content, messages);
		const ticket = launchedFor(content);
		if (ticket === null) continue;
		// A message copied from an earlier transcript stays with that one.
		for (const id of [...messages.keys()].slice(known)) {
			ticketOfMessage.set(id, ticket);
		}
	}

	const startedAt = Date.parse(shift.startedAt);
	// An undated message counts: over-reporting is the safe direction.
	const counted = [...messages].filter(
		([, { timestamp }]) => timestamp === null || timestamp >= startedAt,
	);
	const inShift = counted.map(([, message]) => message);
	const byTicket = new Map<string, number>();
	const unpricedTickets = new Set<string>();
	for (const [id, { tokens, unpriced }] of counted) {
		const ticket = ticketOfMessage.get(id);
		if (ticket) {
			byTicket.set(ticket, (byTicket.get(ticket) ?? 0) + tokens.costUsd);
			if (unpriced) unpricedTickets.add(ticket);
		}
	}
	return {
		byTicket,
		unpricedTickets,
		spentUsd: inShift.reduce((sum, m) => sum + m.tokens.costUsd, 0),
		unpricedModels: unpricedModels(inShift),
	};
}

/** The records, and the noted starts that have none: a deleted branch takes its record with it. */
function earlierShifts(projectDir: string, claudeHomeDir: string) {
	const records = readShiftRecords(projectDir).map((stored) => stored.record);
	const recorded = new Set(records.map((r) => r.shiftId));
	const noted = readStartedShifts(claudeHomeDir, primaryCheckout(projectDir))
		.filter((note) => !recorded.has(note.shiftId))
		// When it ended is lost with the record: the deadline is the latest.
		.map((note) => ({ ...note, started: true, endedAt: note.deadline }));
	return [...records, ...noted];
}

export interface BudgetVerdict {
	ok: boolean;
	/** The line `budget-check` prints. */
	line: string;
	/** Both caps are false when something else stopped the shift first. `ticketCapHit` without `spendCapHit` means start no new implementers; work in flight may finish. */
	spendCapHit: boolean;
	ticketCapHit: boolean;
}

/** Throws on anything it cannot read; callers must treat that as stop. */
export function evaluateBudget({
	projectDir,
	claudeHomeDir,
	now,
	sessionId,
	shift: pinned,
}: {
	projectDir: string;
	claudeHomeDir: string;
	now: Date;
	/** The calling session: `CLAUDE_CODE_SESSION_ID`, or a hook input's `session_id`. Subagents share their parent's. */
	sessionId: string | undefined;
	/** Used instead of the shift file, by a hook that has pinned the shift's values. */
	shift?: ShiftFile;
}): BudgetVerdict {
	const stop = (
		reason: string,
		caps = { spendCapHit: false, ticketCapHit: false },
	): BudgetVerdict => ({
		ok: false,
		line: `BUDGET_EXHAUSTED: ${reason}`,
		...caps,
	});

	const config = parseBudgetConfig(
		readFileSync(join(projectDir, "Docs/tickets/budget.json"), "utf-8"),
	);
	const shiftPath = findShiftFile(projectDir);
	const shift =
		pinned ?? (shiftPath === null ? null : readShiftFile(shiftPath));
	// A shift keeps the mode it started in, even across the holiday cutoff.
	const mode = resolveMode(config, shift ? new Date(shift.startedAt) : now);
	const limits = config.modes[mode];

	if (shift && Date.parse(shift.startedAt) > now.getTime()) {
		return stop(`shift ${shift.shiftId} starts in the future`);
	}
	// A resumed or forked session writes transcripts the shift's spend would not include.
	if (shift && sessionId && sessionId !== shift.sessionId) {
		return stop(
			`session ${sessionId} is not shift ${shift.shiftId}'s session ${shift.sessionId}`,
		);
	}
	if (shift && now.getTime() > Date.parse(shift.deadline)) {
		return stop(`shift ${shift.shiftId} is past its deadline`);
	}
	const tooSoon = checkBudget({
		records: earlierShifts(projectDir, claudeHomeDir),
		limits,
		now,
		currentShiftId: shift?.shiftId,
	});
	if (tooSoon) return stop(tooSoon);

	const { spentUsd, unpricedModels: unpriced } = shift
		? shiftSpend({ shift, claudeHomeDir })
		: { spentUsd: 0, unpricedModels: [] };
	const tickets = shift?.ticketsStarted.length ?? 0;
	const caps = {
		spendCapHit: spentUsd >= limits.usdCap,
		ticketCapHit: tickets >= limits.ticketCap,
	};
	if (unpriced.length > 0) {
		return stop(`no price for model ${unpriced.join(", ")}`, caps);
	}
	if (caps.spendCapHit) {
		return stop(`spent ${spentUsd.toFixed(2)} of ${limits.usdCap} USD`, caps);
	}
	if (caps.ticketCapHit) {
		return stop(
			`started ${tickets} of ${limits.ticketCap} tickets, ${TICKET_CAP_REASON}`,
			caps,
		);
	}
	return {
		ok: true,
		line: `BUDGET_OK ${spentUsd.toFixed(2)}/${limits.usdCap} USD, ${tickets}/${limits.ticketCap} tickets, mode ${mode}`,
		...caps,
	};
}

/** Prints the verdict and returns the exit code. Anything that can't be read stops the shift. */
export function runBudgetCheckCli(
	options: Parameters<typeof evaluateBudget>[0],
	print: (line: string) => void = console.log,
): number {
	try {
		const { ok, line } = evaluateBudget(options);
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
		sessionId: process.env.CLAUDE_CODE_SESSION_ID,
	});
}
