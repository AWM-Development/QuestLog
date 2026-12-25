// Tickets and gates read from GitHub issues by REST (G-059); `gh issue` doesn't
// work in cloud shifts. Nothing picks from these yet.

import { ghList, ticketInTitle } from "./pulls.js";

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
}

interface Issue {
	number: number;
	title: string;
	author: string;
	labels: string[];
	milestone: string | null;
	state: string;
	stateReason: string | null;
	body: string | null;
	pullRequest: boolean;
}

const idOf = ({ number, title }: { number: number; title: string }) =>
	ticketInTitle(title) ?? `T-${number}`;

function labelFields(issue: Issue) {
	const fields = {} as Record<LabelKind, string | undefined>;
	for (const kind of LABEL_KINDS) {
		const values = issue.labels
			.filter((label) => label.startsWith(`${kind}:`))
			.map((label) => label.slice(kind.length + 1));
		if (values.length > 1) {
			throw new Error(
				`issue #${issue.number} has more than one ${kind}: label (${values.join(", ")})`,
			);
		}
		fields[kind] = values[0];
	}
	return fields;
}

export function listIssueTickets(repoRoot: string): IssueTicket[] {
	return ghList<Issue>(
		repoRoot,
		"repos/{owner}/{repo}/issues?state=all&per_page=100",
		'.[] | {number,title,author:.user.login,labels:[.labels[].name],milestone:.milestone.title,state,stateReason:.state_reason,body,pullRequest:has("pull_request")}',
	)
		.filter((issue) => !issue.pullRequest)
		.map((issue) => ({
			id: idOf(issue),
			issueNumber: issue.number,
			title: issue.title,
			author: issue.author,
			...labelFields(issue),
			milestone: issue.milestone ?? undefined,
			body: issue.body ?? "",
			state: issue.state,
			stateReason: issue.stateReason,
		}));
}

/** The ids of the issues this one is `blocked by`. */
export function listBlockers(repoRoot: string, issueNumber: number): string[] {
	return ghList<{ number: number; title: string }>(
		repoRoot,
		`repos/{owner}/{repo}/issues/${issueNumber}/dependencies/blocked_by`,
		".[] | {number,title}",
	).map(idOf);
}
