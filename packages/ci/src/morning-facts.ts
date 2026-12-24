// The facts for the morning report (Docs/tickets/MORNING_REPORT.md), also used
// by /lineup and /morning-review. Run by `scripts/morning-facts.sh`; prints one
// line of JSON and writes nothing.
//   [--hours <n>]   how far back to look, 24 by default
//
// PR titles and comments are untrusted: only the titles of the account running
// this are passed on, and no comment text at all.

import { parseArgs } from "node:util";
import {
	type StoredRecord,
	readShiftRecords,
} from "../../core/src/usage-capture/shift-record.js";
import {
	isEntryPoint,
	readFileAtRef,
	resolveRepoRoot,
} from "./guard-utils.js";
import {
	type PullDetails,
	commandLines,
	ghList,
	listPulls,
	ticketOf,
} from "./pulls.js";

const BASE = "origin/develop";
const BLOB_URL = "https://github.com/AWM-Development/QuestLog/blob/develop";
const DOCS_SHOWN = 3;
const HUMAN_LIST_CHECK = "Human-list guard";
const HOUR_MS = 3_600_000;
const SHIFT_BRANCH_RE = /^chore\/(shift-(\d{8})T(\d{6})Z-[0-9a-f]+)/;

export interface FactsDeps {
	now: Date;
	records: () => StoredRecord[];
	pulls: () => PullDetails[];
	/** The login this runs as: Alex's. */
	me: () => string;
	comments: (pr: number) => { author: string; body: string }[];
	/** Names of the checks that failed on a commit. */
	failedChecks: (sha: string) => string[];
	/** The files directly in a folder on develop. */
	developFiles: (dir: string) => { path: string; content: string }[];
	/** Contents of the ticket files added to develop since then. */
	addedTickets: (since: Date) => string[];
	shiftBranches: () => string[];
	trialsPassed: () => boolean;
}

const WAITING = [
	"ready to merge",
	"needs your approval",
	"yours to merge",
	"yours to review: not opened by you",
] as const;
type Waiting = (typeof WAITING)[number];

const clip = (text: string, length: number) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
};

function strategyDocs(deps: FactsDeps) {
	const docs = deps
		.developFiles("Docs/tickets/gated")
		.flatMap(({ path, content }) => {
			const [, id, title] = content.match(/^# (G-\d+) — (.*)$/m) ?? [];
			if (!id) return [];
			const rank = content.match(/^Rank:\s*(\d+)/m)?.[1];
			const question = content.match(
				/^Open question:\s*([\s\S]*?)(?=\n\s*\n|\n(?:Blocks|Notes):|$(?![\s\S]))/m,
			)?.[1];
			return {
				id,
				rank: rank === undefined ? null : Number(rank),
				title: clip(title ?? "", 100),
				question: clip(question ?? "", 200),
				url: `${BLOB_URL}/${path}`,
			};
		})
		.sort(
			(a, b) =>
				(a.rank ?? Number.MAX_SAFE_INTEGER) -
					(b.rank ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
		);
	return {
		top: docs.slice(0, DOCS_SHOWN),
		more: Math.max(0, docs.length - DOCS_SHOWN),
	};
}

/** The last thing this account said about a PR's head: a verdict or the ready marker. */
function reviewState(pr: PullDetails, me: string | null, deps: FactsDeps) {
	const mine = deps.comments(pr.number).filter((c) => c.author === me);
	for (const { body } of mine.reverse()) {
		const marker = body.match(/^Ready to merge: ([0-9a-f]{40}|\w+)/m)?.[1];
		if (marker === pr.sha) return "ready";
		if (/(^|\n)FAIL\s*$/.test(body)) return "failed";
		if (/(^|\n)PASS(-WITH-NOTES)?\s*$/.test(body)) return "passed";
	}
	return null;
}

export function gatherFacts(deps: FactsDeps, hours: number) {
	const since = new Date(deps.now.getTime() - hours * HOUR_MS);
	const isRecent = (time: string) => Date.parse(time) >= since.getTime();
	const errors: string[] = [];
	const attempt = <T>(what: string, fallback: T, read: () => T): T => {
		try {
			return read();
		} catch (error) {
			errors.push(`${what}: ${(error as Error).message}`);
			return fallback;
		}
	};

	const me = attempt<string | null>("account", null, deps.me);
	const allRecords = attempt<StoredRecord[] | null>(
		"shift records",
		null,
		deps.records,
	);
	const recent = (allRecords ?? []).filter((r) => isRecent(r.record.endedAt));
	const pulls = attempt<PullDetails[]>("pull requests", [], deps.pulls).filter(
		(pr) => pr.base === "develop",
	);
	const changelogs = attempt("changelog", [], () =>
		deps.developFiles("Docs/changelog.d"),
	);
	const trial = !attempt("budget", false, deps.trialsPassed);

	const brief = (pr: PullDetails) => ({
		number: pr.number,
		url: pr.url,
		title: pr.author === me ? clip(pr.title, 120) : null,
	});

	const waiting: (ReturnType<typeof brief> & { waiting: Waiting })[] = [];
	const unfinished: (ReturnType<typeof brief> & { state: string })[] = [];
	for (const pr of pulls.filter((p) => p.state === "open")) {
		if (pr.draft) {
			unfinished.push({ ...brief(pr), state: "draft" });
			continue;
		}
		if (pr.author !== me || !pr.sameRepo) {
			waiting.push({ ...brief(pr), waiting: WAITING[3] });
			continue;
		}
		const review = attempt(`PR #${pr.number} comments`, null, () =>
			reviewState(pr, me, deps),
		);
		if (review === "failed") {
			unfinished.push({ ...brief(pr), state: "review failed" });
		} else if (review === "ready") {
			waiting.push({ ...brief(pr), waiting: "ready to merge" });
		} else if (
			attempt(`PR #${pr.number} checks`, [], () =>
				deps.failedChecks(pr.sha),
			).includes(HUMAN_LIST_CHECK)
		) {
			waiting.push({ ...brief(pr), waiting: "needs your approval" });
		} else if (trial) {
			waiting.push({ ...brief(pr), waiting: "yours to merge" });
		} else {
			unfinished.push({ ...brief(pr), state: "not reviewed" });
		}
	}
	waiting.sort(
		(a, b) => WAITING.indexOf(a.waiting) - WAITING.indexOf(b.waiting),
	);

	const mergedPulls = pulls.filter(
		(pr) => pr.mergedAt && isRecent(pr.mergedAt),
	);
	const merged = mergedPulls.map((pr) => {
		const entry = changelogs.find((f) =>
			f.path.endsWith(`/${ticketOf(pr)}.md`),
		);
		return {
			...brief(pr),
			changelog: entry
				? clip(entry.content.replace(/^#.*$/gm, ""), 400)
				: null,
		};
	});

	const shifts = recent.map(({ path, record, body }) => ({
		file: path,
		...record,
		minutes: Math.round(
			(Date.parse(record.endedAt) - Date.parse(record.startedAt)) / 60_000,
		),
		prose: body.trim().slice(0, 3000),
	}));
	const tickets = shifts.flatMap((s) => s.tickets);
	const reverts = [
		...new Set([
			...shifts.flatMap((s) => s.reverts),
			...pulls
				.filter((pr) => /^Revert\b/.test(pr.title) && isRecent(pr.createdAt))
				.map((pr) => pr.number),
		]),
	];
	const total = (values: (number | null)[]) => {
		const known = values.filter((v): v is number => v !== null);
		return known.length
			? Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100
			: null;
	};
	const open = new Set(
		pulls.filter((p) => p.state === "open").map((p) => p.number),
	);
	const recorded = new Set((allRecords ?? []).map((r) => r.record.shiftId));

	return {
		generatedAt: deps.now.toISOString(),
		since: since.toISOString(),
		noRecord: allRecords !== null && shifts.length === 0,
		shiftsWithoutRecord: attempt("shift branches", [], deps.shiftBranches).filter(
			(branch) => {
				const [, id, day, time] = branch.match(SHIFT_BRANCH_RE) ?? [];
				if (!id || recorded.has(id)) return false;
				return isRecent(
					`${day}T${time}Z`.replace(
						/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/,
						"$1-$2-$3T$4:$5:$6",
					),
				);
			},
		),
		shifts,
		needsYou: {
			mergeOrder: [
				...new Set(shifts.flatMap((s) => s.mergeOrder)),
			].filter((n) => open.has(n)),
			strategyDocs: attempt("strategy docs", { top: [], more: 0 }, () =>
				strategyDocs(deps),
			),
			pullRequests: waiting,
		},
		merged,
		unfinished,
		problems: {
			reverts,
			blocked: tickets.filter((t) => t.outcome === "blocked").map((t) => t.id),
		},
		securityFinding: shifts.some((s) => s.securityFinding),
		numbers: {
			shifts: shifts.filter((s) => s.started).length,
			ticketsStarted: tickets.length,
			ticketsMerged: mergedPulls.filter((pr) => ticketOf(pr)).length,
			minutes: total(shifts.map((s) => s.minutes)),
			spentUsd: total(shifts.map((s) => s.spentUsd)),
			capUsd: total(shifts.map((s) => s.capUsd)),
			reverts: reverts.length,
			bugsFiled: attempt("bug tickets", null, () =>
				deps
					.addedTickets(since)
					.filter((content) => /^Self-filed:\s*bug\b/m.test(content)),
			)?.length,
		},
		errors,
	};
}

/** Returns the exit code. */
export function runMorningFacts(
	argv: string[],
	deps: FactsDeps,
	print: (line: string) => void = console.log,
): number {
	try {
		const { values } = parseArgs({
			args: argv,
			options: { hours: { type: "string", default: "24" } },
		});
		const hours = Number(values.hours);
		if (!(hours > 0)) throw new Error("--hours must be a positive number");
		print(JSON.stringify(gatherFacts(deps, hours)));
		return 0;
	} catch (error) {
		print(`FACTS_FAILED: ${(error as Error).message}`);
		return 1;
	}
}

function realDeps(repoRoot: string): FactsDeps {
	const run = commandLines(repoRoot);
	const read = (path: string) => readFileAtRef(repoRoot, BASE, path) ?? "";
	return {
		now: new Date(),
		records: () => readShiftRecords(repoRoot),
		pulls: () => listPulls(repoRoot),
		me: () => run("gh", ["api", "user", "--jq", ".login"])[0] as string,
		comments: (pr) =>
			ghList(
				repoRoot,
				`repos/{owner}/{repo}/issues/${pr}/comments?per_page=100`,
				".[] | {author:.user.login,body}",
			),
		failedChecks: (sha) =>
			ghList(
				repoRoot,
				`repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`,
				'.check_runs[] | select(.conclusion == "failure") | .name | @json',
			),
		developFiles: (dir) =>
			run("git", ["ls-tree", BASE, `${dir}/`])
				.map((line) => line.match(/^\d+ blob \S+\t(.*)$/)?.[1])
				.filter((path): path is string => Boolean(path))
				.map((path) => ({ path, content: read(path) })),
		addedTickets: (since) =>
			run("git", [
				"log",
				BASE,
				`--since=${since.toISOString()}`,
				"--diff-filter=A",
				"--name-only",
				"--format=",
				"--",
				"Docs/tickets/queue",
				"Docs/tickets/backlog",
			]).map(read),
		shiftBranches: () =>
			run("git", ["ls-remote", "--heads", "origin", "chore/shift-*"]).map(
				(line) => line.replace(/^.*refs\/heads\//, ""),
			),
		trialsPassed: () =>
			JSON.parse(read("Docs/tickets/budget.json")).trialsPassed === true,
	};
}

if (isEntryPoint(import.meta.url)) {
	process.exitCode = runMorningFacts(
		process.argv.slice(2),
		realDeps(resolveRepoRoot()),
	);
}
