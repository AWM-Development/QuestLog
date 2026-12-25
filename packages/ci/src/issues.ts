// Tickets and gates read from GitHub issues (G-059).

import {
	type BudgetConfig,
	parseBudgetConfig,
} from "../../core/src/usage-capture/budget-guard.js";
import { readFileAtRef } from "./guard-utils.js";
import { commandLines, ghList, ticketInTitle } from "./pulls.js";

const BUDGET_PATH = "Docs/tickets/budget.json";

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

/** With `bodiesBy`, only that login's issues come with their body. */
export function listIssueTickets(
	repoRoot: string,
	bodiesBy?: string,
): IssueTicket[] {
	const body =
		bodiesBy === undefined
			? "body"
			: `body:(if (.user.login // "" | ascii_downcase) == ${JSON.stringify(bodiesBy.toLowerCase())} then .body else "" end)`;
	return ghList<Issue>(
		repoRoot,
		"repos/{owner}/{repo}/issues?state=all&per_page=100",
		`.[] | {number,title,author:.user.login,labels:[.labels[].name],milestone:.milestone.title,state,stateReason:.state_reason,${body},pullRequest:has("pull_request")}`,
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
