// Writes the machine part of a shift record, from tmp/shift.json, the budget
// guard's figures and GitHub. Run by `scripts/shift-record.sh`. A source that
// can't be read is recorded as unknown: the record still gets written.
//   [--stop <why>] [--security-finding]
//   --not-started <the SHIFT_NOT_STARTED line>

import { randomBytes } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
	parseBudgetConfig,
	resolveMode,
	shiftSpend,
} from "../../core/src/usage-capture/budget-guard.js";
import {
	type BudgetMode,
	type ShiftFile,
	primaryCheckout,
	readShiftFile,
} from "../../core/src/usage-capture/shift-file.js";
import {
	type RecordedTicket,
	type ShiftRecord,
	formatRecord,
	parseRecord,
	recordPath,
} from "../../core/src/usage-capture/shift-record.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import { type PullDetails, listPulls, ticketOf } from "./pulls.js";

const PROSE = `
## Unfinished and next command

## Problems

## Needs Alex

## Notes
`;

export interface WriteDeps {
	/** The primary checkout. */
	root: string;
	claudeHomeDir: string;
	now: Date;
	sessionId: string | undefined;
	pulls: () => PullDetails[];
}

/** Null, with a warning, for a source that can't be read. */
function attempt<T>(
	print: (line: string) => void,
	what: string,
	read: () => T,
): T | null {
	try {
		return read();
	} catch (error) {
		print(`RECORD_WARNING: ${what} unknown: ${(error as Error).message}`);
		return null;
	}
}

function budgetAt(root: string, at: Date) {
	const config = parseBudgetConfig(
		readFileSync(join(root, "Docs/tickets/budget.json"), "utf-8"),
	);
	const mode: BudgetMode = resolveMode(config, at);
	return { mode, capUsd: config.modes[mode].usdCap };
}

function blockedIds(dir: string): Set<string> {
	const folder = join(dir, "Docs/tickets/blocked");
	const names = existsSync(folder) ? readdirSync(folder) : [];
	return new Set(names.flatMap((name) => name.match(/^T-\d+/) ?? []));
}

function recordedTicket(
	id: string,
	pulls: PullDetails[] | null,
	blocked: Set<string>,
): Omit<RecordedTicket, "usd"> {
	const mine = (pulls ?? []).filter((pr) => ticketOf(pr) === id);
	const merged = mine.filter((pr) => pr.mergedAt);
	const open = mine.filter((pr) => pr.state === "open");
	const kept = merged.length + open.length > 0 ? [...merged, ...open] : mine;
	const outcome = merged.length
		? "merged"
		: blocked.has(id)
			? "blocked"
			: pulls === null
				? "unknown"
				: open.some((pr) => !pr.draft)
					? "ready"
					: open.length
						? "draft"
						: mine.length
							? "closed"
							: "no PR";
	return { id, outcome, prs: kept.map((pr) => pr.number) };
}

function neverStarted(
	line: string,
	deps: WriteDeps,
	print: (line: string) => void,
): ShiftRecord {
	const at = deps.now.toISOString();
	const stamp = at.replace(/[-:]|\.\d+/g, "");
	const budget = attempt(print, "budget", () => budgetAt(deps.root, deps.now));
	return {
		shiftId: `shift-${stamp}-${randomBytes(2).toString("hex")}`,
		sessionId: deps.sessionId ?? null,
		mode: budget?.mode ?? null,
		started: false,
		startedAt: at,
		endedAt: at,
		spentUsd: 0,
		capUsd: budget?.capUsd ?? null,
		tickets: [],
		mergeOrder: [],
		reverts: [],
		securityFinding: false,
		stopReason: line,
	};
}

function ran(
	shift: ShiftFile,
	dir: string,
	{ stop, securityFinding }: { stop?: string; securityFinding: boolean },
	deps: WriteDeps,
	print: (line: string) => void,
): ShiftRecord {
	const { now } = deps;
	const deadline = Date.parse(shift.deadline);
	const spend = attempt(print, "spend", () =>
		shiftSpend({ shift, claudeHomeDir: deps.claudeHomeDir }),
	);
	if (spend?.unpricedModels.length) {
		print(
			`RECORD_WARNING: no price for ${spend.unpricedModels.join(", ")}: the spend leaves it out`,
		);
	}
	const pulls = attempt(print, "pull requests", () =>
		deps.pulls().filter((pr) => pr.sameRepo && pr.base === "develop"),
	);
	const blocked = blockedIds(dir);
	const ids = new Set([
		...shift.ticketsStarted,
		...(spend?.byTicket.keys() ?? []),
	]);
	const tickets = [...ids].map((id) => ({
		...recordedTicket(id, pulls, blocked),
		usd: cents(spend?.byTicket.get(id)),
	}));
	const openNumbers = (matches: (pr: PullDetails) => boolean) =>
		(pulls ?? [])
			.filter((pr) => pr.state === "open" && !pr.draft && matches(pr))
			.map((pr) => pr.number);

	return {
		shiftId: shift.shiftId,
		sessionId: shift.sessionId,
		mode: shift.mode,
		started: true,
		startedAt: shift.startedAt,
		endedAt: new Date(Math.min(now.getTime(), deadline)).toISOString(),
		spentUsd: cents(spend?.spentUsd),
		capUsd:
			attempt(
				print,
				"budget",
				() => budgetAt(deps.root, new Date(shift.startedAt)).capUsd,
			) ?? null,
		tickets,
		// The plans first: each ticket PR's guards read them from develop.
		mergeOrder:
			shift.mode === "trial"
				? [
						...openNumbers((pr) => pr.head === `chore/${shift.shiftId}-plans`),
						...tickets.flatMap((t) =>
							openNumbers((pr) => ticketOf(pr) === t.id),
						),
					]
				: [],
		reverts: (pulls ?? [])
			.filter(
				(pr) =>
					/^Revert\b/.test(pr.title) &&
					Date.parse(pr.createdAt) >= Date.parse(shift.startedAt),
			)
			.map((pr) => pr.number),
		securityFinding,
		stopReason:
			stop ??
			(now.getTime() > deadline
				? "not recorded: written after the deadline"
				: "not recorded"),
	};
}

const cents = (usd: number | undefined) =>
	usd === undefined ? null : Math.round(usd * 100) / 100;

/** Returns the exit code. */
export function runWriteShiftRecord(
	argv: string[],
	deps: WriteDeps,
	print: (line: string) => void = console.log,
): number {
	try {
		const { values } = parseArgs({
			args: argv,
			options: {
				stop: { type: "string" },
				"not-started": { type: "string" },
				"security-finding": { type: "boolean", default: false },
			},
		});
		// The shift's worktree, so the record is committed with its bookkeeping.
		const worktree = join(deps.root, "tmp/worktrees/shift");
		const dir = existsSync(worktree) ? worktree : deps.root;
		const notStarted = values["not-started"];
		const record =
			notStarted === undefined
				? ran(
						readShiftFile(join(deps.root, "tmp/shift.json")),
						dir,
						{
							stop: values.stop,
							securityFinding: values["security-finding"] === true,
						},
						deps,
						print,
					)
				: neverStarted(notStarted, deps, print);

		const path = join(dir, recordPath(record));
		const body = existsSync(path)
			? parseRecord(readFileSync(path, "utf-8"), path).body
			: PROSE;
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, formatRecord(record, body));
		print(`RECORD_WRITTEN ${path}`);
		return 0;
	} catch (error) {
		print(`RECORD_FAILED: ${(error as Error).message}`);
		return 1;
	}
}

if (isEntryPoint(import.meta.url)) {
	const root = primaryCheckout(resolveRepoRoot());
	process.exitCode = runWriteShiftRecord(process.argv.slice(2), {
		root,
		claudeHomeDir: homedir(),
		now: new Date(),
		sessionId: process.env.CLAUDE_CODE_SESSION_ID,
		pulls: () => listPulls(root),
	});
}
