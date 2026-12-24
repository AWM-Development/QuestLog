// After a merge: did dev come up healthy on that commit? It says "healthy" only
// or "failed" only when the smoke run can be tied to the new code, and never
// reverts by itself.
import { isEntryPoint } from "./guard-utils.js";
import {
	EXIT as MERGE_EXIT,
	type Polling,
	REPO,
	type Result,
	ghApi,
} from "./merge-pr.js";

export const EXIT = {
	healthy: 0,
	failed: 1,
	error: MERGE_EXIT.error,
	unknown: 4,
} as const;

const HEALTH_URL = "https://questlog-dev.fly.dev/health";
const WORKFLOW = `repos/${REPO}/actions/workflows/smoke-test-dev.yml`;
const DEFAULT_POLLING: Polling = { attempts: 27, intervalMs: 20_000 };

export interface Health {
	status?: string;
	/** The commit dev is running, if it says. */
	commit?: string;
}

export interface SmokeRun {
	id: number;
	event: string;
	status: string;
	conclusion: string | null;
	/** The commit the run checked out. */
	head_sha: string;
}

export interface WatchDeps {
	/** Null when dev doesn't answer. */
	health: () => Promise<Health | null>;
	/** Smoke runs that pushing the merge commit started. */
	pushRuns: () => SmokeRun[];
	/** Hand-started smoke runs on develop. */
	developRuns: () => SmokeRun[];
	dispatchSmoke: () => void;
	sleep: (ms: number) => Promise<unknown>;
}

async function poll<T>(
	deps: WatchDeps,
	{ attempts, intervalMs }: Polling,
	read: () => T | Promise<T>,
	done: (value: T) => boolean,
): Promise<T> {
	let value = await read();
	for (let i = 1; i < attempts && !done(value); i++) {
		await deps.sleep(intervalMs);
		value = await read();
	}
	return value;
}

function revertSteps(sha: string): string {
	const branch = `fix/revert-${sha.slice(0, 8)}`;
	return `Revert through a PR, never a push to develop:
  git fetch origin develop
  git worktree add tmp/worktrees/revert-${sha.slice(0, 8)} -b ${branch} origin/develop
  cd tmp/worktrees/revert-${sha.slice(0, 8)}
  git revert --no-edit ${sha}
  git push origin HEAD:refs/heads/${branch}
  gh api repos/${REPO}/pulls -f base=develop -f head=${branch} -f title="Revert ${sha.slice(0, 8)}: dev smoke test failed [skip-doc-check] [skip-impl-notes]"
Then have it reviewed and merged like any PR, and file a bug ticket.
If the revert touches the must-approve list, it waits for Alex.`;
}

export async function watchDev(
	sha: string,
	deps: WatchDeps,
	polling = DEFAULT_POLLING,
): Promise<Result> {
	const health = await poll(
		deps,
		polling,
		deps.health,
		// A healthy answer without a commit will never name one.
		(h) => h?.commit === sha || (h?.status === "ok" && !h.commit),
	);
	const deployed = health?.commit === sha;

	let findRun = () => deps.pushRuns().sort((a, b) => b.id - a.id)[0];
	if (deployed) {
		const before = Math.max(0, ...deps.developRuns().map((r) => r.id));
		deps.dispatchSmoke();
		findRun = () =>
			deps
				.developRuns()
				.find((r) => r.event === "workflow_dispatch" && r.id > before);
	}
	const run = await poll(
		deps,
		polling,
		findRun,
		(r) => r?.status === "completed",
	);
	const after = (await deps.health())?.commit;
	// develop may have moved before the run we started picked its commit.
	const ran = run?.head_sha === sha;
	const tied = deployed && ran && after === sha;
	const conclusion = run?.status === "completed" ? run.conclusion : null;

	if (conclusion === "failure" || conclusion === "timed_out") {
		// The run started on the new code; dev going quiet since is no excuse.
		if (deployed && ran && (after === sha || after === undefined)) {
			return {
				code: EXIT.failed,
				messages: [
					`failed: the dev smoke test ended in ${conclusion}.`,
					revertSteps(sha),
				],
			};
		}
		return {
			code: EXIT.unknown,
			messages: [
				`unknown: smoke run ${run?.id} ended in ${conclusion}, but it can't be tied to ${sha}.`,
				"Don't revert on this alone: read the run and tell the orchestrator.",
			],
		};
	}
	if (conclusion === "success" && tied) {
		return {
			code: EXIT.healthy,
			messages: [`healthy: dev runs ${sha} and its smoke test passed.`],
		};
	}
	let reason = `no finished smoke run for it (${conclusion ?? "none"})`;
	if (!deployed) reason = `dev never said it was running ${sha}`;
	else if (run && !ran) reason = `the smoke run tested ${run.head_sha}`;
	else if (after !== sha) {
		reason = "dev stopped reporting that commit during the smoke test";
	}
	return { code: EXIT.unknown, messages: [`unknown: ${reason}.`] };
}

function realDeps(sha: string): WatchDeps {
	// One page, newest first: older runs can't be the one we want.
	const runs = (query: string) =>
		ghApi([
			`${WORKFLOW}/runs?${query}&per_page=20`,
			"--jq",
			".workflow_runs[] | {id, event, status, conclusion, head_sha}",
		])
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line) as SmokeRun);
	return {
		health: async () => {
			try {
				const response = await fetch(HEALTH_URL, {
					signal: AbortSignal.timeout(10_000),
				});
				return response.ok ? ((await response.json()) as Health) : null;
			} catch {
				return null;
			}
		},
		pushRuns: () => runs(`head_sha=${sha}&event=push`),
		developRuns: () => runs("branch=develop&event=workflow_dispatch"),
		dispatchSmoke: () => {
			ghApi([
				"--method",
				"POST",
				`${WORKFLOW}/dispatches`,
				"-f",
				"ref=develop",
			]);
		},
		sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
	};
}

export async function runCli(args: string[]): Promise<Result> {
	const [sha = ""] = args;
	if (args.length !== 1 || !/^[0-9a-f]{40}$/.test(sha)) {
		throw new Error("Usage: watch-dev.sh <full merge commit sha>");
	}
	return watchDev(sha, realDeps(sha));
}

if (isEntryPoint(import.meta.url)) {
	runCli(process.argv.slice(2)).then(
		({ code, messages }) => {
			console.log(messages.join("\n"));
			process.exitCode = code;
		},
		(error: Error) => {
			console.error(`unknown: ${error.message}`);
			process.exitCode = EXIT.error;
		},
	);
}
