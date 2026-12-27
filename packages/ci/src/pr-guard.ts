// Runs develop's must-approve guard for one PR, for the merge script and the
// reports, so they can't disagree about whether it waits for Alex.

import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMAND_TIMEOUT_MS } from "../../core/src/usage-capture/shift-record.js";
import { type PullDetails, commandLines, failureReason } from "./pulls.js";

export const REPO = "AWM-Development/QuestLog";

export const LIMITS_MS = {
	git: COMMAND_TIMEOUT_MS,
	install: 5 * 60_000,
	guard: 2 * 60_000,
};

export interface GuardedPr {
	number: number | string;
	sha: string;
	/** The head branch. */
	ref: string;
	/** The head's repository. */
	repo: string;
	labels: string[];
}

export type GuardOutcome = "waiting" | "passed";

function git(cwd: string, args: string[], timeoutMs: number): void {
	const { status, signal, stderr, error } = spawnSync("git", args, {
		cwd,
		encoding: "utf-8",
		timeout: timeoutMs,
	});
	if (status !== 0) {
		// The extra fields are what `failureReason` reads.
		throw Object.assign(new Error(`git ${args.join(" ")} failed: ${stderr}`), {
			status,
			signal,
			stderr,
			code: (error as { code?: string })?.code,
			timeoutMs,
		});
	}
}

/** The line of a failed run that says what went wrong, not where it was thrown. */
function complaint(stdout: string, stderr: string): string {
	const lines = (text: string) =>
		text.split("\n").filter((l) => l.trim() !== "" && !l.startsWith(">"));
	const errors = lines(stderr);
	return (
		errors.find((l) => /^\s*(\w*Error\b|❌|fatal:|gh:)/.test(l)) ??
		errors[0] ??
		lines(stdout)[0] ??
		""
	);
}

/** `develop` is a clean checkout of origin/develop; `target` is made here. */
export function runPrGuard(
	develop: string,
	target: string,
	pr: GuardedPr,
	limits = LIMITS_MS,
) {
	git(
		develop,
		["fetch", "-q", "origin", `refs/pull/${pr.number}/head`],
		limits.git,
	);
	// The guard reads git objects only, so the PR's files stay unwritten.
	git(
		develop,
		["worktree", "add", "-q", "--detach", "--no-checkout", target, pr.sha],
		limits.git,
	);
	const outcomeFile = `${target}.outcome`;
	rmSync(outcomeFile, { force: true });
	const run = spawnSync(
		"bash",
		[join(develop, "scripts/ci-run.sh"), "human-list"],
		{
			encoding: "utf-8",
			timeout: limits.guard,
			env: {
				...process.env,
				GUARD_REPO_ROOT: target,
				BASE_BRANCH: "develop",
				PR_LABELS: JSON.stringify(pr.labels),
				PR_NUMBER: String(pr.number),
				HEAD_SHA: pr.sha,
				HEAD_REF: pr.ref,
				HEAD_REPO: pr.repo,
				GITHUB_REPOSITORY: REPO,
				GITHUB_OUTPUT: outcomeFile,
			},
		},
	);
	const written = existsSync(outcomeFile)
		? readFileSync(outcomeFile, "utf-8")
		: "";
	const said = written.match(/^outcome=(waiting|passed)$/m)?.[1] as
		| GuardOutcome
		| undefined;
	/** Why it has no outcome, fit to show. */
	const why = () =>
		failureReason({
			status: run.status,
			signal: run.signal,
			code: (run.error as { code?: string } | undefined)?.code,
			stderr: complaint(run.stdout ?? "", run.stderr ?? ""),
			timeoutMs: limits.guard,
		});
	const output = `${run.stdout}${run.stderr}`.trim();
	return {
		status: run.status,
		output:
			run.status === null
				? `${output}\nThe guard did not finish: ${why()}`.trim()
				: output,
		/**
		 * Null when the guard broke, or never ran. A pass counts only from a run
		 * that succeeded, as the merge script has it.
		 */
		outcome: said === "passed" && run.status !== 0 ? null : (said ?? null),
		why,
	};
}

export type GuardVerdict =
	| { outcome: GuardOutcome }
	| { outcome: null; why: string };

export interface PrChecker {
	/** Never throws. */
	check: (pr: PullDetails) => GuardVerdict;
	/** Removes what `check` made. */
	close: () => void;
}

/**
 * The guard for as many PRs as are asked about. The first one makes a clean
 * checkout of origin/develop with its own install, as scripts/merge-pr.sh does.
 */
export function prChecker(repoRoot: string, limits = LIMITS_MS): PrChecker {
	let work: string | undefined;
	let setUpFailure: string | undefined;
	const setUp = (): string => {
		// A real path, for the reason in scripts/merge-pr.sh.
		const made = realpathSync(mkdtempSync(join(tmpdir(), "questlog-guard.")));
		work = made;
		git(
			repoRoot,
			[
				"fetch",
				"-q",
				"origin",
				"+refs/heads/develop:refs/remotes/origin/develop",
			],
			limits.git,
		);
		const develop = join(made, "develop");
		git(
			repoRoot,
			["worktree", "add", "-q", "--detach", develop, "origin/develop"],
			limits.git,
		);
		commandLines(develop, limits.install)("pnpm", [
			"install",
			"--frozen-lockfile",
			"--prefer-offline",
			"--filter",
			"@questlog/ci...",
		]);
		return made;
	};
	let ready: string | undefined;

	return {
		check: (pr) => {
			if (setUpFailure === undefined && ready === undefined) {
				try {
					ready = setUp();
				} catch (error) {
					setUpFailure = `no clean checkout of develop: ${failureReason(error)}`;
				}
			}
			if (ready === undefined) {
				return { outcome: null, why: setUpFailure as string };
			}
			try {
				const run = runPrGuard(
					join(ready, "develop"),
					mkdtempSync(join(ready, "target-")),
					{
						number: pr.number,
						sha: pr.sha,
						ref: pr.head,
						repo: pr.headRepo ?? "",
						labels: pr.labels,
					},
					limits,
				);
				return run.outcome
					? { outcome: run.outcome }
					: { outcome: null, why: run.why() };
			} catch (error) {
				return { outcome: null, why: failureReason(error) };
			}
		},
		close: () => {
			if (work === undefined || !existsSync(work)) return;
			for (const name of readdirSync(work)) {
				try {
					git(
						repoRoot,
						["worktree", "remove", "--force", join(work, name)],
						limits.git,
					);
				} catch {
					// Not a worktree; the folder goes below either way.
				}
			}
			rmSync(work, { recursive: true, force: true });
		},
	};
}
