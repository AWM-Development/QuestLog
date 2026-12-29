// Tickets and gates read from GitHub issues (G-059).

import {
	type BudgetConfig,
	parseBudgetConfig,
} from "../../core/src/usage-capture/budget-guard.js";
import { readFileAtRef } from "./guard-utils.js";
import { ReadError, commandLines, ghList, ticketInTitle } from "./pulls.js";

const BUDGET_PATH = "Docs/tickets/budget.json";

/** Where security findings are kept: its issues are the `S-` tickets. */
export const SECURITY_REPO = "AWM-Development/questlog-security";

/** The plan the orchestrator commits for a ticket. */
export const planPath = (id: string) => `Docs/tickets/plans/${id}.md`;

/** Where tickets are read from, and whose issues count, as committed at `ref`. */
export function ticketConfigAt(
	repoRoot: string,
	ref: string,
): Pick<BudgetConfig, "ticketSource" | "ticketAuthor"> {
	// ls-tree fails on a bad ref, which `git show` can't tell from a missing file.
	const found = commandLines(repoRoot)("git", [
		"ls-tree",
		"--name-only",
		ref,
		"--",
		BUDGET_PATH,
	]);
	if (found.length === 0) return { ticketSource: "files", ticketAuthor: "" };
	const { ticketSource, ticketAuthor } = parseBudgetConfig(
		readFileAtRef(repoRoot, ref, BUDGET_PATH) ?? "",
	);
	return { ticketSource, ticketAuthor };
}

/** A ticket field held in a label named `<kind>:<value>`. */
export const LABEL_KINDS = [
	"priority",
	"tier",
	"model",
	"status",
	"gate",
] as const;
export type LabelKind = (typeof LABEL_KINDS)[number];

export interface IssueTicket extends Record<LabelKind, string | undefined> {
	id: string;
	issueNumber: number;
	title: string;
	/** The login that opened it. */
	author: string;
	milestone: string | undefined;
	body: string;
	state: string;
	/** GitHub's `not_planned` is a won't-fix. */
	stateReason: string | null;
	createdAt?: string;
	url?: string;
	/** Fixed on `develop`, not yet on `main`. */
	awaitingRelease?: boolean;
}

/** As read from GitHub, which always says when and where. */
export type ListedIssue = IssueTicket & { createdAt: string; url: string };

interface Issue {
	number: number;
	title: string;
	author: string;
	labels: string[];
	milestone: string | null;
	state: string;
	stateReason: string | null;
	body: string | null;
	createdAt: string;
	url: string;
	pullRequest: boolean;
}

// A private ticket's id is its number: no title can claim another.
const idOf = (
	{ number, title }: { number: number; title: string },
	repo?: string,
) =>
	repo === SECURITY_REPO
		? `S-${number}`
		: (ticketInTitle(title) ?? `T-${number}`);

function labelFields(issue: Issue) {
	const fields = {} as Record<LabelKind, string | undefined>;
	for (const kind of LABEL_KINDS) {
		const values = issue.labels
			.filter((label) => label.startsWith(`${kind}:`))
			.map((label) => label.slice(kind.length + 1));
		if (values.length > 1) {
			// The label values are the issue's text, so they are left out.
			throw new ReadError(
				`issue #${issue.number} has more than one ${kind}: label`,
			);
		}
		fields[kind] = values[0];
	}
	return fields;
}

export const sameLogin = (a: string, b: string) =>
	a.toLowerCase() === b.toLowerCase();

/** Issue text on one line: the `m` regexes also break at U+2028 and U+2029. */
export const oneLine = (text: string) =>
	text.replace(/[\r\n\u2028\u2029]+/g, " ");

/** Starts the shift record's line for issues it couldn't list. */
export const BLOCKED_UNKNOWN = "- Blocked tickets unknown:";

/** A title without the `T-###` or `G-###` it opens with. */
export const bareTitle = (title: string) =>
	title.replace(/^[TG]-\d+\b[\s:—-]*/, "");

/** Starts the shift record's line for tickets with no `status:` label. */
export const NO_STATUS = "- No status label:";

export const isGate = ({ gate, title }: IssueTicket) =>
	gate !== undefined || /^G-\d+\b/.test(title);

/** With `bodiesBy`, only that login's issues come with their body. */
export function listIssueTickets(
	repoRoot: string,
	bodiesBy?: string,
	repo?: string,
): ListedIssue[] {
	const body =
		bodiesBy === undefined
			? "body"
			: `body:(if (.user.login // "" | ascii_downcase) == ${JSON.stringify(bodiesBy.toLowerCase())} then .body else "" end)`;
	return ghList<Issue>(
		repoRoot,
		`repos/${repo ?? "{owner}/{repo}"}/issues?state=all&per_page=100`,
		`.[] | {number,title,author:.user.login,labels:[.labels[].name],milestone:.milestone.title,state,stateReason:.state_reason,${body},createdAt:.created_at,url:.html_url,pullRequest:has("pull_request")}`,
	)
		.filter((issue) => !issue.pullRequest)
		.map((issue) => ({
			id: idOf(issue, repo),
			issueNumber: issue.number,
			title: issue.title,
			author: issue.author,
			...labelFields(issue),
			milestone: issue.milestone ?? undefined,
			body: issue.body ?? "",
			state: issue.state,
			stateReason: issue.stateReason,
			createdAt: issue.createdAt,
			url: issue.url,
			...(issue.labels.includes("awaiting-release") && {
				awaitingRelease: true,
			}),
		}));
}

/** The ticket author's issues, the only ones whose text may be passed on. */
export function listOwnIssues(
	repoRoot: string,
	ticketAuthor: string,
	repo?: string,
): ListedIssue[] {
	return listIssueTickets(repoRoot, ticketAuthor, repo)
		.filter((issue) => sameLogin(issue.author, ticketAuthor))
		.map((issue) => ({ ...issue, title: oneLine(issue.title) }));
}

/** `listOwnIssues`, or null where tickets are files at `ref`. */
export function ownIssuesAt(
	repoRoot: string,
	ref: string,
	repo?: string,
): ListedIssue[] | null {
	const { ticketSource, ticketAuthor } = ticketConfigAt(repoRoot, ref);
	if (ticketSource !== "issues") return null;
	return listOwnIssues(repoRoot, ticketAuthor, repo);
}

/**
 * The ids of the issues this one is `blocked by`. With `titlesBy`, another
 * login's is named by its number, whatever its title says.
 */
export function listBlockers(
	repoRoot: string,
	issueNumber: number,
	titlesBy?: string,
	repo?: string,
): string[] {
	return ghList<{
		number: number;
		title: string;
		author: string;
		from: string;
	}>(
		repoRoot,
		`repos/${repo ?? "{owner}/{repo}"}/issues/${issueNumber}/dependencies/blocked_by`,
		'.[] | {number,title,author:(.user.login // ""),from:(.repository_url // "")}',
	).map((blocker) => {
		// A blocker may live in the other repo, where the same number is another
		// ticket.
		const home = !blocker.from
			? repo
			: blocker.from.endsWith(`/${SECURITY_REPO}`)
				? SECURITY_REPO
				: undefined;
		return titlesBy === undefined || sameLogin(blocker.author, titlesBy)
			? idOf(blocker, home)
			: idOf({ number: blocker.number, title: "" }, home);
	});
}

/** The addresses of the open issues this one blocks, in any repo. */
export function listBlocking(repoRoot: string, issueNumber: number): string[] {
	return ghList<{ url: string }>(
		repoRoot,
		`repos/{owner}/{repo}/issues/${issueNumber}/dependencies/blocking`,
		'.[] | select(.state == "open") | {url:.html_url}',
	).map((blocked) => blocked.url);
}
