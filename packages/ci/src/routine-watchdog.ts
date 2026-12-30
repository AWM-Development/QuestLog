// Did the night shift, the morning email and the Sunday audit happen? Run daily
// by .github/workflows/routine-watchdog.yml, apart from the scheduler that runs
// the routines. Keeps one issue open while something is missing.
// Exit: 0 all ran, 1 something is missing, 2 all ran but the issue can't be closed.

import {
	type StoredRecord,
	readShiftRecords,
} from "../../core/src/usage-capture/shift-record.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import { oneLine, sameLogin, ticketConfigAt } from "./issues.js";
import { AUDIT_REPORT_RE, REPORTS_DIR } from "./morning-facts.js";
import {
	NO_REASON,
	ReadError,
	commandLines,
	failureReason,
	ghList,
} from "./pulls.js";

const BASE = "origin/develop";
/** "Morning email log": closed, holding one `Last sent: <UTC time>` line. */
const EMAIL_LOG_ISSUE = 953;
export const ALARM_TITLE = "Routine watchdog: a routine is missing";
export const ALARM_AUTHOR = "github-actions[bot]";
const DAILY_HOURS = 26;
const AUDIT_DAYS = 8;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** How far ahead of this clock a time may be and still be believed. */
const DRIFT_MS = HOUR_MS;

interface Issue {
	number: number;
	title: string;
	author: string;
}

export interface WatchdogDeps {
	now: Date;
	/** The shift records on develop. */
	records: () => StoredRecord[];
	emailLog: () => { author: string; body: string };
	ticketAuthor: () => string;
	/** The names of the files in the reports folder on develop. */
	reportNames: () => string[];
	openIssues: () => Issue[];
	open: (title: string, body: string) => void;
	comment: (issueNumber: number, body: string) => void;
	close: (issueNumber: number) => void;
}

/** The real cause on one line, with nothing that could ping anyone. */
function reasonFor(error: unknown): string {
	const known = failureReason(error);
	const said =
		known === NO_REASON ? oneLine((error as Error).message ?? "") : known;
	return said.replace(/[@`]/g, "").slice(0, 200) || NO_REASON;
}

interface Dated {
	/** When it says it happened, in epoch milliseconds. */
	at: number;
	/** What to call it in a reason. */
	name: string;
}

/**
 * The latest entry that isn't dated in the future, and a sentence naming those
 * that are: one mistyped date must neither count as a run nor hide a real one.
 */
function latest<T extends Dated>(now: Date, entries: T[]) {
	const limit = now.getTime() + DRIFT_MS;
	const future = entries.filter(({ at }) => at > limit);
	return {
		newest: entries
			.filter(({ at }) => at <= limit)
			.sort((a, b) => b.at - a.at)[0],
		ignored: future.length
			? ` Ignored as dated in the future: ${future.map(({ name }) => name).join(", ")}.`
			: "",
	};
}

function shiftMissing(deps: WatchdogDeps): string | null {
	const { newest, ignored } = latest(
		deps.now,
		deps.records().map(({ path, record: { endedAt } }) => ({
			at: Date.parse(endedAt),
			name: `${path} (ended ${endedAt})`,
			endedAt,
		})),
	);
	if (newest && deps.now.getTime() - newest.at <= DAILY_HOURS * HOUR_MS) {
		return null;
	}
	if (!newest) {
		return ignored
			? `there is no shift record on develop to count.${ignored}`
			: "there is no shift record on develop, none at all.";
	}
	return `no shift record on develop has ended in the last ${DAILY_HOURS} hours. The newest ended ${newest.endedAt}.${ignored}`;
}

function emailMissing(deps: WatchdogDeps): string | null {
	const { author, body } = deps.emailLog();
	const log = `the log (issue #${EMAIL_LOG_ISSUE})`;
	if (!sameLogin(author, deps.ticketAuthor())) {
		return `${log} was not opened by the ticket author, so it isn't trusted.`;
	}
	// The body is never quoted: only a time that parsed, or the word "never".
	const value = body.match(/^Last sent: (\S+)\s*$/)?.[1] ?? "";
	if (value === "never") {
		return `${log} says "never": no send has been recorded.`;
	}
	const sent = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(value)
		? Date.parse(value)
		: Number.NaN;
	if (Number.isNaN(sent)) return `${log} holds no time it can be read by.`;
	const age = deps.now.getTime() - sent;
	if (age < -DRIFT_MS) return `${log} gives a time in the future, ${value}.`;
	if (age <= DAILY_HOURS * HOUR_MS) return null;
	return `${log} says it was last sent ${value}, more than ${DAILY_HOURS} hours ago.`;
}

function auditMissing(deps: WatchdogDeps): string | null {
	const reports = deps.reportNames().flatMap((name) => {
		const date = name.match(AUDIT_REPORT_RE)?.[1];
		return date ? [{ at: Date.parse(date), name, date }] : [];
	});
	// Nothing is expected before the first audit.
	if (reports.length === 0) return null;
	const { newest, ignored } = latest(deps.now, reports);
	const today = Date.parse(deps.now.toISOString().slice(0, 10));
	if (newest && (today - newest.at) / DAY_MS <= AUDIT_DAYS) return null;
	const dated = newest ? ` The newest is dated ${newest.date}.` : "";
	return `no report on develop is dated within the last ${AUDIT_DAYS} days.${dated}${ignored}`;
}

const CHECKS = [
	["Night shift", shiftMissing],
	["Morning email", emailMissing],
	["Sunday audit", auditMissing],
] as const;

/** One line for each routine that is missing; a failed read counts as missing. */
function missingRoutines(deps: WatchdogDeps): string[] {
	return CHECKS.flatMap(([name, check]) => {
		try {
			const said = check(deps);
			return said === null ? [] : [`${name}: ${said}`];
		} catch (error) {
			return [`${name}: could not be checked: ${reasonFor(error)}`];
		}
	});
}

export function runWatchdog(deps: WatchdogDeps): {
	code: number;
	messages: string[];
} {
	const missing = missingRoutines(deps);
	const messages = missing.length ? [...missing] : ["Every routine ran."];
	const code = missing.length ? 1 : 0;
	try {
		const ours = deps
			.openIssues()
			.filter(
				({ title, author }) => title === ALARM_TITLE && author === ALARM_AUTHOR,
			)
			.map(({ number }) => number);
		if (missing.length === 0) {
			for (const number of ours) deps.close(number);
			return { code, messages };
		}
		const body = `As of ${deps.now.toISOString()}:\n\n${missing.map((line) => `- ${line}`).join("\n")}\n`;
		if (ours[0] === undefined) deps.open(ALARM_TITLE, body);
		else deps.comment(ours[0], body);
	} catch (error) {
		messages.push(`The alarm issue could not be updated: ${reasonFor(error)}`);
		return { code: code || 2, messages };
	}
	return { code, messages };
}

export function realDeps(repoRoot: string): WatchdogDeps {
	const run = commandLines(repoRoot);
	const filesOnDevelop = (dir: string) =>
		run("git", ["ls-tree", "--name-only", BASE, `${dir}/`]);
	// Every value is its own argument: none reaches a shell.
	const write = (...args: string[]) => {
		run("gh", ["api", ...args]);
	};
	const issues = "repos/{owner}/{repo}/issues";
	return {
		now: new Date(),
		records: () => {
			const all = readShiftRecords(repoRoot);
			// Also read from unmerged shift branches, which don't count.
			const onDevelop = new Set(filesOnDevelop("Docs/tickets/shift-records"));
			return all.filter((stored) => onDevelop.has(stored.path));
		},
		emailLog: () => {
			const [log] = ghList<{ author: string; body: string }>(
				repoRoot,
				`${issues}/${EMAIL_LOG_ISSUE}`,
				'{author:.user.login,body:(.body // "")}',
			);
			if (!log) throw new ReadError("gh returned no log issue");
			return log;
		},
		ticketAuthor: () => {
			const { ticketAuthor } = ticketConfigAt(repoRoot, BASE);
			if (!ticketAuthor) {
				throw new ReadError("budget.json on develop names no ticketAuthor");
			}
			return ticketAuthor;
		},
		reportNames: () =>
			filesOnDevelop(REPORTS_DIR).map((path) =>
				path.slice(path.lastIndexOf("/") + 1),
			),
		openIssues: () =>
			ghList<Issue>(
				repoRoot,
				`${issues}?state=open&per_page=100`,
				'.[] | select(has("pull_request")|not) | {number,title,author:.user.login}',
			),
		open: (title, body) =>
			write(issues, "-f", `title=${title}`, "-f", `body=${body}`),
		comment: (number, body) =>
			write(`${issues}/${number}/comments`, "-f", `body=${body}`),
		close: (number) =>
			write(
				"-X",
				"PATCH",
				`${issues}/${number}`,
				"-f",
				"state=closed",
				"-f",
				"state_reason=completed",
			),
	};
}

if (isEntryPoint(import.meta.url)) {
	const { code, messages } = runWatchdog(realDeps(resolveRepoRoot()));
	console.log(messages.join("\n"));
	process.exitCode = code;
}
