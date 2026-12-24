// Writes the machine part of a shift record, from tmp/shift.json, the budget
// guard's figures and GitHub. Run by `scripts/shift-record.sh`. A source that
// can't be read is recorded as unknown: the record still gets written.
//   [--stop <why>] [--security-finding]
//   --not-started <the SHIFT_NOT_STARTED line> [--id <shiftId>]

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
	plansBranch,
	recordPath,
} from "../../core/src/usage-capture/shift-record.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import {
	type Readiness,
	type ReviewSources,
	readiness,
	reviewSources,
} from "./pr-readiness.js";
import { type PullDetails, ghList, listPulls, ticketOf } from "./pulls.js";

const PROSE = `## Unfinished and next command

## Problems

## Needs Alex

## Notes
`;

export interface WriteDeps extends ReviewSources {
	/** The primary checkout. */
	root: string;
	claudeHomeDir: string;
	now: Date;
	sessionId: string | undefined;
	pulls: () => PullDetails[];
	/** The workflow runs on a commit, the latest of each workflow. */
	runIds: (sha: string) => number[];
}

type Judged = PullDetails & { state_: Readiness };

/** The open PRs a trial leaves to Alex, the plans first, each judged. */
function judged(
	shiftId: string,
	tickets: string[],
	pulls: PullDetails[],
	deps: WriteDeps,
	print: (line: string) => void,
): { plans: Judged | undefined; tickets: Judged[] } {
	const open = pulls.filter((pr) => pr.state === "open" && !pr.draft);
	const judge = (pr: PullDetails): Judged => ({
		...pr,
		state_: attempt(print, `review of PR #${pr.number}`, () =>
			readiness(pr, deps.me(), deps),
		) ?? { ready: false, reason: "review or checks unknown" },
	});
	const plans = pulls.find(
		(pr) => pr.state === "open" && pr.head === plansBranch(shiftId),
	);
	return {
		// A draft plans PR still comes before every ticket PR.
		plans:
			plans &&
			(plans.draft
				? { ...plans, state_: { ready: false, reason: "still a draft" } }
				: judge(plans)),
		tickets: tickets
			.flatMap((id) => open.filter((pr) => ticketOf(pr) === id))
			.map(judge),
	};
}

/** What may be merged, in order: nothing while the plans wait. */
function mergeable({ plans, tickets }: ReturnType<typeof judged>): Judged[] {
	if (plans && !plans.state_.ready) return [];
	return [...(plans ? [plans] : []), ...tickets].filter(
		(pr) => pr.state_.ready,
	);
}

/** What Alex does after a trial shift. The script owns this block, so the morning report can repeat it. */
function forAlex(
	found: ReturnType<typeof judged>,
	deps: WriteDeps,
	print: (line: string) => void,
): string {
	const offered = mergeable(found);
	const { plans } = found;
	const tickets = offered.filter((pr) => pr.number !== plans?.number);
	const reruns = tickets.flatMap((pr) => {
		const ids = attempt(print, "check runs", () => deps.runIds(pr.sha));
		return ids?.length
			? ids.map((id) => `\`gh run rerun ${id}\``)
			: [`\`gh run rerun <run-id>\` for ${pr.url}`];
	});
	const held = offered.filter((pr) => pr.state_.ready && pr.state_.held);
	const urls = (list: Judged[]) => list.map((pr) => pr.url).join(", ");
	const left = found.tickets.flatMap(({ url, state_ }) =>
		state_.ready ? [] : [`${url} (${state_.reason})`],
	);
	const steps = [
		plans &&
			(plans.state_.ready
				? `Merge the plans PR first: ${plans.url}`
				: `Merge nothing yet: the plans PR is not ready (${plans.state_.reason}): ${plans.url}`),
		plans?.state_.ready &&
			reruns.length > 0 &&
			`Then re-run ALL checks on each ticket PR, not only the failed ones (the scope check passed without a plan): ${reruns.join(", ")}`,
		held.length > 0 &&
			`Add \`alex-approved\` to what only the must-approve list holds: ${urls(held)}`,
		tickets.length > 0 && `Merge in this order: ${urls(tickets)}`,
		left.length > 0 && `Not ready, so leave: ${left.join(", ")}`,
		"Merge this record PR last.",
	].filter((step): step is string => Boolean(step));
	return `## For Alex\n\n${steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}\n`;
}

/** The body with the script's block at the top, in place of an earlier one. */
function withForAlex(body: string, block: string): string {
	const rest = body.replace(/^## For Alex\n[\s\S]*?(?=^## |(?![\s\S]))/m, "");
	return `${block}\n${rest.replace(/^\n+/, "")}`;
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
	id: string | undefined,
	deps: WriteDeps,
	print: (line: string) => void,
): ShiftRecord {
	const at = deps.now.toISOString();
	const stamp = at.replace(/[-:]|\.\d+/g, "");
	const budget = attempt(print, "budget", () => budgetAt(deps.root, deps.now));
	return {
		shiftId: id ?? `shift-${stamp}-${randomBytes(2).toString("hex")}`,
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
	pulls: PullDetails[] | null,
	{ stop, securityFinding }: { stop?: string; securityFinding: boolean },
	deps: WriteDeps,
	print: (line: string) => void,
): Omit<ShiftRecord, "mergeOrder"> {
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
	const blocked = blockedIds(dir);
	const ids = new Set([
		...shift.ticketsStarted,
		...(spend?.byTicket.keys() ?? []),
	]);
	const tickets = [...ids].map((id) => ({
		...recordedTicket(id, pulls, blocked),
		usd: spend?.unpricedTickets.has(id) ? null : cents(spend?.byTicket.get(id)),
	}));

	return {
		shiftId: shift.shiftId,
		sessionId: shift.sessionId,
		mode: shift.mode,
		started: true,
		startedAt: shift.startedAt,
		endedAt: new Date(Math.min(now.getTime(), deadline)).toISOString(),
		// A total that leaves a model out is not the spend.
		spentUsd: spend?.unpricedModels.length ? null : cents(spend?.spentUsd),
		capUsd:
			attempt(
				print,
				"budget",
				() => budgetAt(deps.root, new Date(shift.startedAt)).capUsd,
			) ?? null,
		tickets,
		reverts: (pulls ?? [])
			.filter(
				(pr) =>
					/^Revert\b/.test(pr.title) &&
					pr.mergedAt &&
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
				id: { type: "string" },
				"security-finding": { type: "boolean", default: false },
			},
		});
		const notStarted = values["not-started"];
		const shift =
			notStarted === undefined
				? readShiftFile(join(deps.root, "tmp/shift.json"))
				: null;
		// The shift's worktree, so the record is committed with its bookkeeping.
		const inWorktree = (id: string) => {
			const worktree = join(deps.root, "tmp/worktrees", id);
			return existsSync(worktree) ? worktree : deps.root;
		};
		let pulls: PullDetails[] | null = null;
		let record: ShiftRecord;
		let found: ReturnType<typeof judged> = { plans: undefined, tickets: [] };
		if (shift === null) {
			record = neverStarted(notStarted ?? "", values.id, deps, print);
		} else {
			pulls = attempt(print, "pull requests", () =>
				deps.pulls().filter((pr) => pr.sameRepo && pr.base === "develop"),
			);
			const machine = ran(
				shift,
				inWorktree(shift.shiftId),
				pulls,
				{
					stop: values.stop,
					securityFinding: values["security-finding"] === true,
				},
				deps,
				print,
			);
			if (machine.mode === "trial") {
				found = judged(
					machine.shiftId,
					machine.tickets.map((t) => t.id),
					pulls ?? [],
					deps,
					print,
				);
			}
			record = {
				...machine,
				mergeOrder: mergeable(found).map((pr) => pr.number),
			};
		}
		const dir = inWorktree(record.shiftId);

		const path = join(dir, recordPath(record));
		const body = existsSync(path)
			? parseRecord(readFileSync(path, "utf-8"), path).body
			: PROSE;
		mkdirSync(dirname(path), { recursive: true });
		const trial = record.started && record.mode === "trial";
		writeFileSync(
			path,
			formatRecord(
				record,
				trial ? withForAlex(body, forAlex(found, deps, print)) : body,
			),
		);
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
		...reviewSources(root),
		runIds: (sha) =>
			ghList<number>(
				root,
				`repos/{owner}/{repo}/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`,
				".workflow_runs | group_by(.name)[] | max_by(.id).id",
			),
	});
}
