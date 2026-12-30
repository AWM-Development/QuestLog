// Keeps the Actions bot's approval of a PR in line with its review: approved on
// the exact head a verdict passed, dismissed otherwise. Run by
// .github/workflows/review-approval.yml from develop's copy. The approval is for
// people to see; nothing that merges reads it.

import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";
import { sameLogin, ticketConfigAt } from "./issues.js";
import { findingGap, reviewGap, reviewSources } from "./pr-readiness.js";
import { commandLines, failureReason, ghList, readPull } from "./pulls.js";
import { ALARM_AUTHOR as BOT } from "./routine-watchdog.js";

const BASE = "origin/develop";
/** Finds the bot's one comment on a PR. */
const MARKER = "<!-- review-approval -->";
const SETTING_OFF_RE = /not permitted to (create or )?approve pull requests/i;
const SETTING_OFF =
	'GitHub Actions may not approve pull requests yet. To allow it, turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests". Merging works as before.';
const APPROVAL =
	"The review of this commit passed, and every open finding has a ticket or a reason. A PR on the must-approve list still waits for Alex.";

interface Comment {
	id: number;
	author: string;
	body: string;
}

interface Review {
	id: number;
	author: string;
	state: string;
	sha: string;
}

/** Returns what to log; a line starting `::warning::` is a refusal. */
export function syncApproval(repoRoot: string, number: number): string[] {
	const pr = readPull(repoRoot, number);
	const { ticketAuthor } = ticketConfigAt(repoRoot, BASE);
	if (
		!ticketAuthor ||
		pr.state !== "open" ||
		!pr.sameRepo ||
		pr.base !== "develop" ||
		!sameLogin(pr.author, ticketAuthor)
	) {
		return [`#${number} is not a PR this approves.`];
	}

	const api = "repos/{owner}/{repo}";
	const reviewsPath = `${api}/pulls/${number}/reviews`;
	const run = commandLines(repoRoot);
	const readComments = () =>
		ghList<Comment>(
			repoRoot,
			`${api}/issues/${number}/comments?per_page=100`,
			".[] | {id,author:.user.login,body}",
		);
	const { ticketIds } = reviewSources(repoRoot);
	// Only the ticket author's comments hold verdicts: the workflow's token
	// can't ask `gh` who it is.
	const gapIn = (sha: string, comments: Comment[]) =>
		reviewGap({ sha }, ticketAuthor, comments) ??
		findingGap(ticketAuthor, sha, comments, ticketIds);
	const dismiss = (id: number | string, message: string) =>
		run("gh", [
			"api",
			"-X",
			"PUT",
			`${reviewsPath}/${id}/dismissals`,
			"-f",
			`message=${message}`,
			"-f",
			"event=DISMISS",
		]);

	const comments = readComments();
	const note = comments.find(
		(c) => c.author === BOT && c.body.startsWith(MARKER),
	);
	/** Writes the bot's comment, unless it already says this. */
	const say = (text: string) => {
		const body = `${MARKER}\n${text}`;
		if (note?.body === body) return;
		run("gh", [
			"api",
			...(note
				? ["-X", "PATCH", `${api}/issues/comments/${note.id}`]
				: [`${api}/issues/${number}/comments`]),
			"-f",
			`body=${body}`,
		]);
	};

	const gap = gapIn(pr.sha, comments);
	const live = ghList<Review>(
		repoRoot,
		`${reviewsPath}?per_page=100`,
		".[] | {id,author:.user.login,state,sha:.commit_id}",
	).filter((r) => r.author === BOT && r.state === "APPROVED");
	for (const review of live) {
		if (gap || review.sha !== pr.sha) {
			dismiss(review.id, "This approval no longer matches the review.");
		}
	}

	if (gap) {
		// Before any verdict there is nothing to explain.
		if (reviewGap(pr, ticketAuthor, comments) !== "no review") {
			say(`Not approved: commit ${pr.sha}: ${gap}.`);
		}
		return [`#${number} not approved: ${gap}.`];
	}

	if (!live.some((r) => r.sha === pr.sha)) {
		let id: string | undefined;
		try {
			[id] = run("gh", [
				"api",
				reviewsPath,
				"-f",
				`commit_id=${pr.sha}`,
				"-f",
				"event=APPROVE",
				"-f",
				`body=${APPROVAL}`,
				"--jq",
				".id",
			]);
		} catch (error) {
			const { stdout, stderr } = error as { stdout?: string; stderr?: string };
			const why = SETTING_OFF_RE.test(`${stdout}\n${stderr}`)
				? SETTING_OFF
				: `GitHub refused the approval: ${failureReason(error)}`;
			say(`Not approved: ${why}`);
			return [`::warning::#${number} not approved: ${why}`];
		}
		// A push or a verdict may have landed while this ran.
		const now = readPull(repoRoot, number);
		if (now.sha !== pr.sha || gapIn(now.sha, readComments())) {
			dismiss(id ?? "", "The PR changed while it was being approved.");
			return [`#${number} changed during the run: approval dismissed.`];
		}
	}
	if (note) say(`Approved: commit ${pr.sha}.`);
	return [`#${number} approved at ${pr.sha}.`];
}

/** Never throws: a red check on the head would make the merge script refuse. */
export function runCli(repoRoot: string, args: string[]): string[] {
	const [number = ""] = args;
	if (args.length !== 1 || !/^\d+$/.test(number)) {
		return ["::warning::Usage: review-approval.sh <pr>"];
	}
	try {
		return syncApproval(repoRoot, Number(number));
	} catch (error) {
		return [`::warning::Review approval failed: ${failureReason(error)}`];
	}
}

if (isEntryPoint(import.meta.url)) {
	console.log(runCli(resolveRepoRoot(), process.argv.slice(2)).join("\n"));
}
