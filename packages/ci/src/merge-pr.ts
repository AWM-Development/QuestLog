// The reviewer's only way to merge (REVIEW.md). Run through scripts/merge-pr.sh,
// which runs this file from a clean checkout of origin/develop so a PR can't
// change the rules it is judged by. There is deliberately no override.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isEntryPoint } from "./guard-utils.js";
import { ghList } from "./human-list-guard.js";
import { reviewGap, reviewSources } from "./pr-readiness.js";

export const REPO = "AWM-Development/QuestLog";

/** The jobs CI runs on a PR. A test keeps this equal to the workflow files. */
export const EXPECTED_CHECKS = [
	"Lint · Typecheck · Test",
	"Guards (doc-sync · migration · mockup · impl-notes-health)",
	"Ticket Guards (Gate · Scope · Report)",
	"Red-Check (TDD Enforcement)",
	"Validate workflow files",
	"Human-list guard",
];

// A guard that never ran also exits 0, for example when pnpm matches nothing.
const GUARD_PASSED = "✅ Human-list guard passed";

export const EXIT = { merged: 0, refused: 1, error: 2, pending: 3 } as const;

export interface PullRequest {
	state: string;
	draft: boolean;
	base: { ref: string; repo: { full_name: string } };
	head: { sha: string; ref: string; repo: { full_name: string } | null };
	labels: { name: string }[];
	title: string;
}

export interface CheckRun {
	/** For GitHub Actions, the job's id too. */
	id?: number;
	name: string;
	status: string;
	conclusion: string | null;
	app: { slug: string } | null;
}

export interface MergeDeps {
	pullRequest: () => PullRequest;
	checkRuns: () => CheckRun[];
	/** `trialsPassed` in develop's Docs/tickets/budget.json. */
	trialsPassed: () => unknown;
	humanListGuard: (pr: PullRequest) => { ok: boolean; output: string };
	/** Why the reviewer hasn't passed this commit, or null. */
	reviewGap: () => string | null;
	merge: (sha: string) => { merged: boolean; sha: string };
	sleep: (ms: number) => Promise<unknown>;
}

export interface Polling {
	attempts: number;
	intervalMs: number;
}

export interface Result {
	code: number;
	messages: string[];
}

const DEFAULT_POLLING: Polling = { attempts: 27, intervalMs: 20_000 };

function prRefusals(pr: PullRequest, sha: string): string[] {
	const refusals: string[] = [];
	if (pr.state !== "open") refusals.push(`The PR is not open (${pr.state}).`);
	if (pr.draft) refusals.push("The PR is a draft.");
	if (pr.base.ref !== "develop") {
		refusals.push(`The PR targets "${pr.base.ref}", not develop.`);
	}
	if (
		pr.base.repo.full_name !== REPO ||
		pr.head.repo?.full_name !== pr.base.repo.full_name
	) {
		refusals.push("The PR comes from a fork or another repository.");
	}
	if (pr.head.sha !== sha) {
		refusals.push(
			`The PR head is ${pr.head.sha}, not the reviewed commit ${sha}.`,
		);
	}
	return refusals;
}

// The one run that may be ignored: the script runs that guard itself.
const redoneHere = (r: CheckRun) =>
	r.name === "Human-list guard" && r.conclusion === "cancelled";

// A closed PR leaves a skipped ledger job on its commit; that says nothing about the code.
const skippedExtra = (r: CheckRun) =>
	r.conclusion === "skipped" &&
	!(EXPECTED_CHECKS as readonly string[]).includes(r.name);

// Every run counts: one name can have a run from each PR on the commit. A re-run
// stays in its own suite, where `filter=latest` leaves out the earlier attempt.
export function checkState(runs: CheckRun[]) {
	const counted = runs.filter(
		(r) =>
			r.app?.slug === "github-actions" && !redoneHere(r) && !skippedExtra(r),
	);
	const names = (list: CheckRun[]) => [...new Set(list.map((r) => r.name))];
	const done = counted.filter((r) => r.status === "completed");
	return {
		missing: EXPECTED_CHECKS.filter(
			(name) => !counted.some((r) => r.name === name),
		),
		pending: names(counted.filter((r) => r.status !== "completed")),
		failed: [
			...new Set(
				done
					.filter((r) => r.conclusion !== "success")
					.map((r) => `${r.name} (${r.conclusion})`),
			),
		],
	};
}

type CheckState = ReturnType<typeof checkState>;

const settled = (s: CheckState) =>
	s.failed.length > 0 || s.missing.length + s.pending.length === 0;

function checkMessages({ missing, pending, failed }: CheckState): string[] {
	return [
		...failed.map((name) => `Check failed: ${name}.`),
		...missing.map((name) => `Check missing: ${name}.`),
		...pending.map((name) => `Check still running: ${name}.`),
	];
}

async function waitForChecks(
	deps: MergeDeps,
	{ attempts, intervalMs }: Polling,
): Promise<CheckState> {
	let state = checkState(deps.checkRuns());
	for (let i = 1; i < attempts && !settled(state); i++) {
		await deps.sleep(intervalMs);
		state = checkState(deps.checkRuns());
	}
	return state;
}

export async function mergePr(
	sha: string,
	deps: MergeDeps,
	polling = DEFAULT_POLLING,
): Promise<Result> {
	const refused = (messages: string[], code: number = EXIT.refused) => ({
		code,
		messages: ["Not merged.", ...messages],
	});
	const switchedOff =
		deps.trialsPassed() === true
			? []
			: ["Merging is off: trialsPassed is not true in develop's budget.json."];

	const reviewRefusals = () => {
		const gap = deps.reviewGap();
		return gap ? [`The reviewer hasn't passed ${sha}: ${gap}.`] : [];
	};

	const before = [...prRefusals(deps.pullRequest(), sha), ...reviewRefusals()];
	// Checks on a commit that can't merge aren't worth waiting for.
	if (before.length > 0) return refused([...before, ...switchedOff]);

	const state = await waitForChecks(deps, polling);
	if (!settled(state)) {
		return refused(
			[...checkMessages(state), ...switchedOff],
			switchedOff.length > 0 ? EXIT.refused : EXIT.pending,
		);
	}

	const guard = deps.humanListGuard(deps.pullRequest());
	const held = guard.ok
		? []
		: [
				`The must-approve guard did not pass for ${sha}. If it lists files below, this PR is Alex's to merge: leave it, don't rework it to get round the list, and tell the orchestrator.\n${guard.output}`,
			];
	const refusals = [...checkMessages(state), ...held, ...switchedOff];
	if (refusals.length > 0) return refused(refusals);

	// The guard takes a while: look again, at the PR last.
	const again = checkState(deps.checkRuns());
	if (checkMessages(again).length > 0) {
		return refused(
			checkMessages(again),
			again.failed.length > 0 ? EXIT.refused : EXIT.pending,
		);
	}

	const changed = [...prRefusals(deps.pullRequest(), sha), ...reviewRefusals()];
	if (changed.length > 0) return refused(changed);

	// GitHub refuses this call if the head is no longer `sha`.
	const merge = deps.merge(sha);
	return merge.merged
		? { code: EXIT.merged, messages: [`Merged as ${merge.sha}.`] }
		: refused(["GitHub did not report the PR as merged."]);
}

function git(cwd: string, args: string[]): void {
	const { status, stderr } = spawnSync("git", args, {
		cwd,
		encoding: "utf-8",
	});
	if (status !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
}

/** `workDir/develop` is the clean checkout; `workDir/target` is made here. */
function realDeps(number: string, sha: string, workDir: string): MergeDeps {
	const develop = join(workDir, "develop");
	const one = <T>(endpoint: string) => ghList<T>(endpoint, ".")[0] as T;
	return {
		pullRequest: () => one<PullRequest>(`repos/${REPO}/pulls/${number}`),
		checkRuns: () =>
			ghList<CheckRun>(
				`repos/${REPO}/commits/${sha}/check-runs?per_page=100&filter=latest`,
				".check_runs[]",
			),
		trialsPassed: () =>
			JSON.parse(
				readFileSync(join(develop, "Docs/tickets/budget.json"), "utf-8"),
			).trialsPassed,
		reviewGap: () => {
			const { me, comments } = reviewSources(develop);
			return reviewGap({ sha }, me(), comments(Number(number)));
		},
		humanListGuard: (pr) => {
			const target = join(workDir, "target");
			git(develop, ["fetch", "-q", "origin", `refs/pull/${number}/head`]);
			// The guard reads git objects only, so the PR's files stay unwritten.
			git(develop, [
				"worktree",
				"add",
				"-q",
				"--detach",
				"--no-checkout",
				target,
				sha,
			]);
			const run = spawnSync(
				"bash",
				[join(develop, "scripts/ci-run.sh"), "human-list"],
				{
					encoding: "utf-8",
					env: {
						...process.env,
						GUARD_REPO_ROOT: target,
						BASE_BRANCH: "develop",
						PR_LABELS: JSON.stringify(pr.labels.map((l) => l.name)),
						PR_NUMBER: number,
						// A claude/* branch names its ticket only here.
						PR_TITLE: pr.title,
						HEAD_SHA: sha,
						HEAD_REF: pr.head.ref,
						HEAD_REPO: pr.head.repo?.full_name ?? "",
						GITHUB_REPOSITORY: REPO,
					},
				},
			);
			const output = `${run.stdout}${run.stderr}`.trim();
			return {
				ok: run.status === 0 && output.includes(GUARD_PASSED),
				output,
			};
		},
		merge: (head) =>
			JSON.parse(
				ghApi([
					"--method",
					"PUT",
					`repos/${REPO}/pulls/${number}/merge`,
					"-f",
					`sha=${head}`,
					"-f",
					"merge_method=squash",
				]),
			),
		sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
	};
}

export function ghApi(args: string[]): string {
	const { status, stdout, stderr } = spawnSync("gh", ["api", ...args], {
		encoding: "utf-8",
	});
	if (status !== 0) throw new Error(`gh api failed: ${stdout}${stderr}`);
	return stdout;
}

export async function runCli(args: string[]): Promise<Result> {
	const [number = "", sha = "", workDir = ""] = args;
	if (
		args.length !== 3 ||
		!/^\d+$/.test(number) ||
		!/^[0-9a-f]{40}$/.test(sha)
	) {
		throw new Error("Usage: merge-pr.sh <pr> <full reviewed commit sha>");
	}
	return mergePr(sha, realDeps(number, sha, workDir));
}

if (isEntryPoint(import.meta.url)) {
	runCli(process.argv.slice(2)).then(
		({ code, messages }) => {
			console.log(messages.join("\n"));
			process.exitCode = code;
		},
		(error: Error) => {
			console.error(`Not merged. ${error.message}`);
			process.exitCode = EXIT.error;
		},
	);
}
