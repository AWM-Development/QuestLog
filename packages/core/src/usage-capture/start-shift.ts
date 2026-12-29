// The shift file's writer, run by `scripts/start-shift.sh`. Agents never write
// `tmp/shift.json` by hand.
//   start               check the budget, then write the file
//   describe            mode, limits and budget; writes nothing
//   room                "<tickets left> <ticket cap> <tickets started>"
//   add-ticket <T-###>  record a ticket, before its implementer launches

import { randomBytes } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	evaluateBudget,
	parseBudgetConfig,
	resolveMode,
} from "./budget-guard.js";
import {
	type ShiftFile,
	findShiftFile,
	noteStartedShift,
	primaryCheckout,
	readShiftFile,
} from "./shift-file.js";

const SHIFT_MINUTES = 120;

interface Options {
	projectDir: string;
	claudeHomeDir: string;
	now: Date;
	sessionId: string | undefined;
}

function limitsAt(projectDir: string, at: Date) {
	const config = parseBudgetConfig(
		readFileSync(join(projectDir, "Docs/tickets/budget.json"), "utf-8"),
	);
	const mode = resolveMode(config, at);
	return { mode, limits: config.modes[mode] };
}

function write(path: string, shift: ShiftFile): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(
		`${path}.${process.pid}`,
		`${JSON.stringify(shift, null, 2)}\n`,
	);
	renameSync(`${path}.${process.pid}`, path);
}

function start(options: Options): string[] {
	const { projectDir, now, sessionId } = options;
	if (!sessionId) throw new Error("CLAUDE_CODE_SESSION_ID is not set");
	const path = join(primaryCheckout(projectDir), "tmp/shift.json");
	if (existsSync(path)) {
		const running = readShiftFile(path);
		if (now.getTime() < Date.parse(running.deadline)) {
			throw new Error(
				`shift ${running.shiftId} is running until ${running.deadline}`,
			);
		}
	}

	const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
	const shift: ShiftFile = {
		shiftId: `shift-${stamp}-${randomBytes(2).toString("hex")}`,
		sessionId,
		startedAt: now.toISOString(),
		deadline: new Date(now.getTime() + SHIFT_MINUTES * 60_000).toISOString(),
		mode: limitsAt(projectDir, now).mode,
		ticketsStarted: [],
	};
	const verdict = evaluateBudget({ ...options, shift });
	if (!verdict.ok) throw new Error(verdict.line);
	noteStartedShift(options.claudeHomeDir, {
		shiftId: shift.shiftId,
		root: primaryCheckout(projectDir),
		startedAt: shift.startedAt,
		deadline: shift.deadline,
	});
	write(path, shift);
	return [
		`SHIFT_STARTED ${shift.shiftId} mode ${shift.mode}, deadline ${shift.deadline}`,
		verdict.line,
	];
}

function describeShift(options: Options): string[] {
	const { mode, limits } = limitsAt(options.projectDir, options.now);
	const lanes = `${limits.lanes} lane${limits.lanes === 1 ? "" : "s"}`;
	return [
		`mode: ${mode}`,
		`limits: ${lanes}, ${limits.usdCap} USD, ${limits.ticketCap} tickets, ${SHIFT_MINUTES} minutes (${limits.shiftsPerDay} shifts a day, ${limits.minHoursBetweenShifts}h apart)`,
		evaluateBudget(options).line,
	];
}

function room({ projectDir, now }: Options): string[] {
	const path = findShiftFile(projectDir);
	const shift = path === null ? null : readShiftFile(path);
	const { limits } = limitsAt(
		projectDir,
		shift ? new Date(shift.startedAt) : now,
	);
	const started = shift?.ticketsStarted ?? [];
	const left = Math.max(0, limits.ticketCap - started.length);
	return [[left, limits.ticketCap, started.join(",")].join(" ").trim()];
}

function addTicket({ projectDir, sessionId }: Options, ticket = ""): string[] {
	if (!/^T-\d+$/.test(ticket))
		throw new Error(`"${ticket}" is not a ticket id`);
	const path = findShiftFile(projectDir);
	if (path === null) throw new Error("no shift is running");
	const shift = readShiftFile(path);
	if (sessionId !== shift.sessionId) {
		throw new Error(`shift ${shift.shiftId} belongs to another session`);
	}
	const ticketsStarted = [...new Set([...shift.ticketsStarted, ticket])];
	const { limits } = limitsAt(projectDir, new Date(shift.startedAt));
	const added = ticketsStarted.length > shift.ticketsStarted.length;
	if (added && ticketsStarted.length > limits.ticketCap) {
		throw new Error(
			`${ticket} not recorded: the cap is ${limits.ticketCap} tickets and ${shift.ticketsStarted.length} are recorded`,
		);
	}
	write(path, { ...shift, ticketsStarted });
	return [`tickets started: ${ticketsStarted.join(", ")}`];
}

/** Returns the exit code. Anything that can't be read is a refusal. */
export function runShiftCli(
	[command, argument]: string[],
	options: Options,
	print: (line: string) => void = console.log,
): number {
	const commands: Record<string, () => string[]> = {
		start: () => start(options),
		describe: () => describeShift(options),
		room: () => room(options),
		"add-ticket": () => addTicket(options, argument),
	};
	try {
		const run = commands[command ?? ""];
		if (!run) throw new Error(`unknown command "${command}"`);
		for (const line of run()) print(line);
		return 0;
	} catch (error) {
		const prefix = command === "start" ? "SHIFT_NOT_STARTED" : "SHIFT_ERROR";
		print(`${prefix}: ${(error as Error).message}`);
		return 1;
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	process.exitCode = runShiftCli(process.argv.slice(2), {
		projectDir: fileURLToPath(new URL("../../../../", import.meta.url)).replace(
			/\/$/,
			"",
		),
		claudeHomeDir: homedir(),
		now: new Date(),
		sessionId: process.env.CLAUDE_CODE_SESSION_ID,
	});
}
