// The shift record: one file a shift, a machine part in an HTML comment, so a PR
// body opens with the prose, and the prose after it. `packages/ci` writes it; the budget guard and the morning
// report read it.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BUDGET_MODES, type BudgetMode, isZonedTime } from "./shift-file.js";

const RECORDS_DIR = "Docs/tickets/shift-records";
/** How long a `gh` or `git` call may run before it is stopped with SIGKILL. */
export const COMMAND_TIMEOUT_MS = 60_000;
/** A broken record on a branch untouched for longer than this is a leftover. */
const LIVE_BRANCH_MS = 24 * 3_600_000;

/** The routine's two branches for a shift (Docs/tickets/EXECUTOR_ROUTINE.md § 4, § 6). */
export const plansBranch = (shiftId: string) => `chore/${shiftId}`;
export const recordBranch = (shiftId: string) =>
	`${plansBranch(shiftId)}-record`;

export type TicketOutcome =
	| "merged"
	| "ready"
	| "draft"
	| "closed"
	| "blocked"
	| "no PR"
	| "unknown";

export interface RecordedTicket {
	id: string;
	outcome: TicketOutcome;
	prs: number[];
	/** What the agents launched for the ticket cost; null when that can't be told. */
	usd: number | null;
}

/** One thing only Alex can do. */
export interface Need {
	/** The PR it is about, so it can be dropped once that is merged. */
	pr: number | null;
	text: string;
	/** The id of the gate or `status:owner` ticket it asks about. */
	ask?: string;
	/** An ask that was no open gate or owner ticket, or couldn't be checked. */
	unconfirmed?: boolean;
	/** About the record's own PR. */
	own?: boolean;
}

export const needsSentence = (count: number) =>
	count === 0
		? "Nothing needs you"
		: count === 1
			? "1 thing needs you"
			: `${count} things need you`;

export interface ShiftRecord {
	shiftId: string;
	sessionId: string | null;
	mode: BudgetMode | null;
	/** False when `start-shift.sh` refused; such a record counts against no limit. */
	started: boolean;
	startedAt: string;
	endedAt: string;
	/** Null when the transcripts couldn't be read. */
	spentUsd: number | null;
	capUsd: number | null;
	tickets: RecordedTicket[];
	/** Open PRs in the order to merge them, for a trial. */
	mergeOrder: number[];
	/** The "For Alex" list. Absent from records written before it was kept. */
	needs?: Need[];
	/**
	 * What the orchestrator passed with `--ask`: ids of gates and `status:owner`
	 * tickets. Older records hold free text.
	 */
	asks?: string[];
	/** Per PR, the tickets filed for its findings, or "none: <why>". */
	filed?: Record<string, string[]>;
	reverts: number[];
	/**
	 * How many private security tickets the shift flagged; null when that
	 * couldn't be checked. Older records hold a boolean. The finding never goes
	 * in the repo.
	 */
	securityFinding: number | boolean | null;
	stopReason: string;
}

export interface StoredRecord {
	/** Repo-relative. */
	path: string;
	record: ShiftRecord;
	body: string;
}

export function recordPath({
	shiftId,
	startedAt,
}: Pick<ShiftRecord, "shiftId" | "startedAt">): string {
	return `${RECORDS_DIR}/${startedAt.slice(0, 10)}-${shiftId}.md`;
}

export function formatRecord(record: ShiftRecord, body: string): string {
	// Escaped so nothing in a value can close the comment.
	const json = JSON.stringify(record, null, "\t").replaceAll(">", "\\u003e");
	return `<!-- shift-record\n${json}\n-->\n${body}`;
}

/** Throws on a file it can't read: a limit must not be skipped quietly. */
export function parseRecord(
	content: string,
	name: string,
): { record: ShiftRecord; body: string } {
	try {
		const [, json, body = ""] =
			content.match(/^<!-- shift-record\n([\s\S]*?)\n-->\n?([\s\S]*)$/) ?? [];
		if (json === undefined) throw new Error("no machine part at the top");
		const record = JSON.parse(json) as ShiftRecord;
		const valid =
			typeof record.shiftId === "string" &&
			typeof record.started === "boolean" &&
			[record.startedAt, record.endedAt].every(isZonedTime) &&
			(record.mode === null || BUDGET_MODES.includes(record.mode)) &&
			Array.isArray(record.tickets) &&
			Array.isArray(record.mergeOrder) &&
			Array.isArray(record.reverts);
		if (!valid) throw new Error("a field is missing or has the wrong type");
		return { record, body };
	} catch (error) {
		throw new Error(`bad shift record ${name}: ${(error as Error).message}`);
	}
}

/** Branches a record can sit on before it is merged; cloud sessions may only push `claude/*`. */
const RECORD_REFS = [
	"refs/remotes/origin/develop",
	"refs/remotes/origin/chore/shift-*",
	"refs/remotes/origin/claude",
	"refs/heads/chore/shift-*",
];

interface RecordFile {
	path: string;
	content: string;
	/** Where it was read from. */
	ref: string;
	/** Whether failing to read it must stop the caller. */
	live: boolean;
}

/** Every record file, once per content, from the refs already fetched. */
function recordsAtRefs(dir: string): RecordFile[] {
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: dir,
			encoding: "utf-8",
			stdio: ["ignore", "pipe", "pipe"],
			timeout: COMMAND_TIMEOUT_MS,
			killSignal: "SIGKILL",
		});
	const lines = (text: string) => text.split("\n").filter(Boolean);

	const blobs = new Map<string, Omit<RecordFile, "content">>();
	for (const entry of lines(
		git(
			"for-each-ref",
			"--format=%(refname) %(committerdate:unix)",
			...RECORD_REFS,
		),
	)) {
		const [ref = "", committed] = entry.split(" ");
		const live =
			ref === "refs/remotes/origin/develop" ||
			Date.now() - Number(committed) * 1000 < LIVE_BRANCH_MS;
		for (const line of lines(git("ls-tree", "-r", ref, "--", RECORDS_DIR))) {
			const [, sha, path] =
				line.match(/^\d+ blob ([0-9a-f]+)\t(.*\.md)$/) ?? [];
			// A live ref's claim on a file outranks a leftover's.
			if (sha && path && !blobs.get(sha)?.live) {
				blobs.set(sha, {
					path,
					ref: ref.replace(/^refs\/(remotes|heads)\//, ""),
					live,
				});
			}
		}
	}
	return [...blobs].map(([sha, file]) => ({
		...file,
		content: git("cat-file", "blob", sha),
	}));
}

/**
 * One record a shift, the latest copy of it, from the working folder and, in a
 * repository, from develop and the shift branches. Throws on an unreadable one,
 * unless it is only on a branch left alone for a day, which is warned about.
 */
export function readShiftRecords(
	dir: string,
	warn: (message: string) => void = console.warn,
): StoredRecord[] {
	const folder = join(dir, RECORDS_DIR);
	const files: RecordFile[] = existsSync(folder)
		? readdirSync(folder)
				.filter((name) => name.endsWith(".md"))
				.map((name) => ({
					path: `${RECORDS_DIR}/${name}`,
					content: readFileSync(join(folder, name), "utf-8"),
					ref: "the working folder",
					live: true,
				}))
		: [];
	if (existsSync(join(dir, ".git"))) files.push(...recordsAtRefs(dir));

	const byShift = new Map<string, StoredRecord>();
	for (const { path, content, ref, live } of files) {
		// The folder may hold a README.
		if (!/\/\d{4}-\d{2}-\d{2}-/.test(path)) continue;
		let stored: StoredRecord;
		try {
			stored = { path, ...parseRecord(content, `${path} on ${ref}`) };
		} catch (error) {
			if (live) throw error;
			warn(`${(error as Error).message} (an old branch, so ignored)`);
			continue;
		}
		const known = byShift.get(stored.record.shiftId);
		if (
			!known ||
			Date.parse(stored.record.endedAt) > Date.parse(known.record.endedAt)
		) {
			byShift.set(stored.record.shiftId, stored);
		}
	}
	return [...byShift.values()].sort(
		(a, b) => Date.parse(a.record.startedAt) - Date.parse(b.record.startedAt),
	);
}
