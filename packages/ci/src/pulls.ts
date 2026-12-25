// Pull requests read by REST, for the scripts that can't use GraphQL.

import { execFileSync } from "node:child_process";

export const TICKET_BRANCH_RE = /^(?:feat|chore|fix|refactor)\/[^/]+\/t-(\d+)-/;

export interface PullRequest {
	number: number;
	title: string;
	head: string;
	base: string;
	state: string;
	mergedAt: string | null;
	/** False for a fork, whose branch names say nothing about this pipeline. */
	sameRepo: boolean;
}

export interface PullDetails extends PullRequest {
	draft: boolean;
	/** The login that opened it. */
	author: string;
	createdAt: string;
	sha: string;
	url: string;
}

/** The `T-###` a title starts with. */
export function ticketInTitle(title: string): string | undefined {
	const id = title.match(/^T-(\d+)\b/)?.[1];
	return id === undefined ? undefined : `T-${id}`;
}

/** The ticket a PR belongs to, by its branch or, for a cloud branch, its title. */
export function ticketOf(pr: PullRequest): string | undefined {
	const id = pr.head.match(TICKET_BRANCH_RE)?.[1];
	return id === undefined ? ticketInTitle(pr.title) : `T-${id}`;
}

/** Runs a command in the repo and returns its non-empty output lines. */
export function commandLines(repoRoot: string) {
	return (command: string, args: string[]): string[] =>
		execFileSync(command, args, {
			cwd: repoRoot,
			encoding: "utf-8",
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 64 * 1024 * 1024,
		})
			.split("\n")
			.filter((line) => line !== "");
}

/** One JSON value a line, from every page of a REST list. */
export function ghList<T>(repoRoot: string, path: string, jq: string): T[] {
	return commandLines(repoRoot)("gh", [
		"api",
		"--paginate",
		path,
		"--jq",
		jq,
	]).map((line) => JSON.parse(line) as T);
}

export function listPulls(repoRoot: string): PullDetails[] {
	return ghList(
		repoRoot,
		"repos/{owner}/{repo}/pulls?state=all&per_page=100",
		".[] | {number,title,head:.head.ref,base:.base.ref,state,mergedAt:.merged_at,sameRepo:(.head.repo.full_name == .base.repo.full_name),draft,author:.user.login,createdAt:.created_at,sha:.head.sha,url:.html_url}",
	);
}
