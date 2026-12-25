// Whether a PR may be offered to Alex for merging: the reviewer passed its head
// commit, and every check on it is green except the must-approve one.

import { type CheckRun, checkState } from "./merge-pr.js";
import { type PullDetails, ghList } from "./pulls.js";

const HELD_CHECK = "Human-list guard";

export interface ReviewSources {
	/** The login this runs as, whose comments hold the reviewer's verdicts. */
	me: () => string;
	comments: (pr: number) => { author: string; body: string }[];
	checks: (sha: string) => CheckRun[];
}

export type Readiness =
	/** `held`: only the must-approve list stands in the way. */
	{ ready: true; held: boolean } | { ready: false; reason: string };

/** The forms of .claude/agents/reviewer.md. A null sha names no commit. */
function reviewOf(body: string): { sha: string | null; passed: boolean }[] {
	const marker = body.match(/^Ready to merge: `?(\w+)/m)?.[1];
	const [, sha, word] =
		body
			.trimEnd()
			.match(
				/(?:^|\n)(?:Reviewed commit: `?(\w+)`?\s*\n+)?(PASS|PASS-WITH-NOTES|FAIL)$/,
			) ?? [];
	// The verdict line decides; the marker only stands in for a missing one.
	if (word === "FAIL") return [{ sha: sha ?? null, passed: false }];
	if (word) return [{ sha: sha ?? marker ?? null, passed: true }];
	return marker ? [{ sha: marker, passed: true }] : [];
}

/** Why the review of the head commit doesn't count as passed, or null. */
export function reviewGap(
	pr: Pick<PullDetails, "sha">,
	me: string,
	comments: { author: string; body: string }[],
): string | null {
	const reviews = comments
		.filter((c) => c.author === me)
		.flatMap((c) => reviewOf(c.body))
		.reverse();
	for (const { sha, passed } of reviews) {
		if (sha === pr.sha) return passed ? null : "review failed";
		// Which commit it failed is unknown, so it may be this one.
		if (sha === null && !passed) return "review failed";
	}
	return reviews.some((r) => r.sha !== null)
		? "review of an older commit"
		: "no review";
}

export function readiness(
	pr: PullDetails,
	me: string,
	sources: ReviewSources,
): Readiness {
	const review = reviewGap(pr, me, sources.comments(pr.number));
	const { missing, pending, failed } = checkState(sources.checks(pr.sha));
	const heldFailure = `${HELD_CHECK} (failure)`;
	const reasons = [
		...(review ? [review] : []),
		...failed
			.filter((name) => name !== heldFailure)
			.map((name) => `check failed: ${name}`),
		...missing.map((name) => `check missing: ${name}`),
		...pending.map((name) => `check still running: ${name}`),
	];
	return reasons.length
		? { ready: false, reason: reasons.join("; ") }
		: { ready: true, held: failed.includes(heldFailure) };
}

export function reviewSources(repoRoot: string): ReviewSources {
	let login: string | undefined;
	return {
		me: () => {
			login ??= ghList<string>(repoRoot, "user", ".login | @json")[0];
			if (!login) throw new Error("gh names no account");
			return login;
		},
		comments: (pr) =>
			ghList(
				repoRoot,
				`repos/{owner}/{repo}/issues/${pr}/comments?per_page=100`,
				".[] | {author:.user.login,body}",
			),
		checks: (sha) =>
			ghList(
				repoRoot,
				`repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100&filter=latest`,
				".check_runs[]",
			),
	};
}
