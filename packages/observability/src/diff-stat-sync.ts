import { execFile } from "node:child_process";
import { promisify } from "node:util";
import dotenv from "dotenv";
import { eq, isNull } from "drizzle-orm";
import type { Database } from "./db/index.js";
import { ticketRuns } from "./schema/tables.js";

/** Loads repo-root `.env` for local dev; no-op if absent (e.g. CI, which sets OBSERVABILITY_DATABASE_URL directly). */
dotenv.config({ path: "../../.env" });

const execFileAsync = promisify(execFile);

/**
 * Fallback-only: matches this repo's implementation-branch convention for a
 * ticket — `feat/<milestone-group>/t-###-<slug>` (`Docs/tickets/EXECUTOR_ROUTINE.md`)
 * — so a ticket id like "T-055" matches any PR head branch of that shape
 * regardless of milestone group or slug, without either being known
 * upfront. Only used when `findMergedPrForTicket` gets a ledger miss (see
 * below) — GitHub's PR search has no head-branch wildcard qualifier, so
 * this pattern is applied client-side against a listed PR's `head.ref`.
 */
export function ticketBranchPattern(ticketId: string): RegExp {
	const escaped = ticketId.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`^feat/[^/]+/${escaped}-`);
}

export interface GhPrListItem {
	number: number;
	head: { ref: string };
	merged_at: string | null;
}

export interface GhPrViewResult {
	additions: number;
	deletions: number;
	changed_files: number;
}

export interface DiffStats {
	filesChanged: number;
	linesAdded: number;
	linesRemoved: number;
}

/** Maps a REST single-PR (`repos/{owner}/{repo}/pulls/{n}`) response to the three `ticket_runs` diff-stat columns. */
export function mapPrViewToDiffStats(pr: GhPrViewResult): DiffStats {
	return {
		filesChanged: pr.changed_files,
		linesAdded: pr.additions,
		linesRemoved: pr.deletions,
	};
}

/** Runs the `gh` CLI and parses its stdout as JSON — injected everywhere below so tests never shell out for real. */
export type GhRunner = (args: string[]) => Promise<unknown>;

export const runGh: GhRunner = async (args) => {
	const { stdout } = await execFileAsync("gh", args);
	return JSON.parse(stdout);
};

export interface LedgerEntry {
	ticketId: string;
	prNumber: number;
	branch: string;
	mergedAt: string;
}

/** Reads and parses the merge ledger — injected so tests never touch the real one. */
export type LedgerReader = () => Promise<LedgerEntry[]>;

const LEDGER_BRANCH = "ticket-ledger";

/**
 * Tries the ledger `ticket-status-ledger.yml` keeps on the `ticket-ledger`
 * branch (`Docs/IMPLEMENTATION_NOTES.md` § T-116, § T-213) before any `gh`
 * search. The fetch is best-effort, so offline runs use the last fetched
 * copy. A missing branch or file reads as "no entries", not an error.
 */
export async function readLedger(
	cwd: string = process.cwd(),
): Promise<LedgerEntry[]> {
	await execFileAsync(
		"git",
		[
			"fetch",
			"origin",
			`+${LEDGER_BRANCH}:refs/remotes/origin/${LEDGER_BRANCH}`,
		],
		{ cwd },
	).catch(() => {});
	let raw: string;
	try {
		({ stdout: raw } = await execFileAsync(
			"git",
			["show", `origin/${LEDGER_BRANCH}:.merge-ledger.json`],
			{ cwd },
		));
	} catch {
		return [];
	}
	return JSON.parse(raw) as LedgerEntry[];
}

const PR_PAGE_SIZE = 100;

/**
 * Resolves a ticket's merged PR number. Tries the ledger first (see
 * `readLedger`); falls back to a branch-naming-convention search over every
 * PR only for tickets the ledger doesn't cover — by design, every ticket
 * merged before T-116 shipped (`Docs/IMPLEMENTATION_NOTES.md` § T-116
 * documents no historical backfill). Pages until a match or a short page: a
 * single page would read an older ticket as "no PR found". REST, because
 * cloud sessions reject the GraphQL behind `gh pr` (T-204); `--jq` keeps each
 * page small enough for `execFile`'s output buffer.
 */
async function findMergedPrForTicket(
	ticketId: string,
	gh: GhRunner,
	ledger: LedgerReader,
): Promise<number | undefined> {
	const entries = await ledger();
	const ledgerHit = entries.find((entry) => entry.ticketId === ticketId);
	if (ledgerHit) return ledgerHit.prNumber;

	const pattern = ticketBranchPattern(ticketId);
	for (let page = 1; ; page++) {
		const prs = (await gh([
			"api",
			`repos/{owner}/{repo}/pulls?state=all&per_page=${PR_PAGE_SIZE}&page=${page}`,
			"--jq",
			"[.[] | {number, merged_at, head: {ref: .head.ref}}]",
		])) as GhPrListItem[];
		const match = prs.find(
			(pr) => pr.merged_at !== null && pattern.test(pr.head.ref),
		);
		if (match || prs.length < PR_PAGE_SIZE) return match?.number;
	}
}

/**
 * Looks up a ticket's merged PR (see `findMergedPrForTicket`) and writes
 * its diff stats into that ticket's existing `ticket_runs` row (an
 * `UPDATE`, not an insert-on-missing upsert like `ingest.ts`'s
 * `upsertTicketRun` — this only ever runs after ingestion has already
 * created the row). When no merged PR is found, the row is left untouched
 * (diff-stat fields stay null) — an unmerged/never-existing PR is an
 * expected outcome here, not an error.
 */
export async function syncDiffStatsForTicket(
	db: Database,
	ticketId: string,
	gh: GhRunner = runGh,
	ledger: LedgerReader = readLedger,
): Promise<void> {
	const prNumber = await findMergedPrForTicket(ticketId, gh, ledger);
	if (!prNumber) return;

	const view = (await gh([
		"api",
		`repos/{owner}/{repo}/pulls/${prNumber}`,
	])) as GhPrViewResult;

	await db
		.update(ticketRuns)
		.set(mapPrViewToDiffStats(view))
		.where(eq(ticketRuns.ticketId, ticketId));
}

/**
 * Syncs diff stats for every `ticket_runs` row missing them. A null
 * `filesChanged` is the signal a row hasn't been synced yet — all three
 * diff-stat fields are always written together (`mapPrViewToDiffStats`), so
 * checking this one column is sufficient. Rows with no `ticketId` (empty
 * runs, T-046) are skipped — there's no PR to look up for those.
 */
export async function syncAllMissingDiffStats(
	db: Database,
	gh: GhRunner = runGh,
	ledger: LedgerReader = readLedger,
): Promise<void> {
	const rows = await db
		.select({ ticketId: ticketRuns.ticketId })
		.from(ticketRuns)
		.where(isNull(ticketRuns.filesChanged));

	for (const row of rows) {
		if (!row.ticketId) continue;
		await syncDiffStatsForTicket(db, row.ticketId, gh, ledger);
	}
}

/**
 * The guarded entry block's logic, factored out so it's testable without
 * running this file as a script (`.claude/rules/scripts.md`'s dual-mode
 * shape). `loadDb` is injected the same way `cli.ts`'s `runIngestCli` does.
 */
export async function runDiffStatSyncCli(
	argv: string[],
	gh: GhRunner = runGh,
	loadDb: () => Promise<{ db: Database }> = () => import("./db/index.js"),
	ledger: LedgerReader = readLedger,
): Promise<void> {
	const arg = argv[0];
	if (!arg) {
		console.error("Usage: tsx src/diff-stat-sync.ts <T-###|all>");
		process.exitCode = 1;
		return;
	}

	const { db } = await loadDb();
	try {
		if (arg === "all") {
			await syncAllMissingDiffStats(db, gh, ledger);
		} else {
			await syncDiffStatsForTicket(db, arg, gh, ledger);
		}
		console.log(`Synced diff stats for ${arg}`);
	} finally {
		await db.$client.end().catch(() => {});
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	runDiffStatSyncCli(process.argv.slice(2)).catch((err) => {
		console.error("Unexpected diff-stat sync CLI error:", err);
		process.exitCode = 1;
	});
}
