// Pull requests read by REST, for the scripts that can't use GraphQL.

import { execFileSync } from "node:child_process";
import { COMMAND_TIMEOUT_MS } from "../../core/src/usage-capture/shift-record.js";

export const TICKET_BRANCH_RE = /^(?:feat|chore|fix|refactor)\/[^/]+\/t-(\d+)-/;

/** A private security ticket's branch (TICKET_SPEC.md § "Tickets as GitHub issues"). */
const SECURITY_BRANCH_RE = /^(?:feat|chore|fix|refactor)\/m-security\/s-(\d+)-/;

export const isPrivateId = (id: string) => id.startsWith("S-");

/** The ticket a branch names. */
export function ticketInBranch(branch: string): string | undefined {
	const id = branch.match(TICKET_BRANCH_RE)?.[1];
	if (id !== undefined) return `T-${id}`;
	const secret = branch.match(SECURITY_BRANCH_RE)?.[1];
	return secret === undefined ? undefined : `S-${secret}`;
}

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
	/** Label names. */
	labels: string[];
	/** `owner/name` of the head; null once a fork is deleted. */
	headRepo: string | null;
}

/** The `T-###` a title starts with. */
export function ticketInTitle(title: string): string | undefined {
	const id = title.match(/^T-(\d+)\b/)?.[1];
	return id === undefined ? undefined : `T-${id}`;
}

/** The ticket a PR belongs to, by its branch or, for a cloud branch, its title. */
export function ticketOf(pr: PullRequest): string | undefined {
	return (
		ticketInBranch(pr.head) ??
		pr.title.match(/^(S-\d+):/)?.[1] ??
		ticketInTitle(pr.title)
	);
}

/** Runs a command in the repo and returns its non-empty output lines. */
export function commandLines(repoRoot: string, timeoutMs = COMMAND_TIMEOUT_MS) {
	return (command: string, args: string[]): string[] => {
		try {
			return execFileSync(command, args, {
				cwd: repoRoot,
				encoding: "utf-8",
				stdio: ["ignore", "pipe", "pipe"],
				maxBuffer: 64 * 1024 * 1024,
				timeout: timeoutMs,
				killSignal: "SIGKILL",
			})
				.split("\n")
				.filter((line) => line !== "");
		} catch (error) {
			throw Object.assign(error as Error, { timeoutMs });
		}
	};
}

/** An error whose message is written to be shown: it repeats no issue's text. */
export class ReadError extends Error {}

export const NO_REASON = "no reason given";
/** A `SyntaxError`'s message quotes what was parsed, which may be an issue. */
const BAD_JSON = "its output wasn't valid JSON";
const REASON_CHARS = 200;

/** An error's whole message, fit to print. */
export const fullMessage = (error: unknown) =>
	error instanceof SyntaxError ? BAD_JSON : (error as Error).message;

/**
 * Why a read failed, in one line fit to show. Only a `ReadError` or a failed
 * `gh` or `git` call is quoted: any other error may repeat an issue's text.
 * A command's `message` isn't used, as it starts with the command rather than
 * the reason.
 */
export function failureReason(error: unknown): string {
	if (error instanceof ReadError) return error.message;
	if (error instanceof SyntaxError) return BAD_JSON;
	const {
		status,
		signal,
		code,
		stderr,
		timeoutMs = COMMAND_TIMEOUT_MS,
	} = error as {
		status?: number | null;
		signal?: string | null;
		code?: string;
		stderr?: string | Buffer | null;
		timeoutMs?: number;
	};
	// Only a failed command's error has a `status`.
	if (status === undefined) return NO_REASON;
	// Whatever was printed first, these are why the call was stopped.
	if (code === "ETIMEDOUT") return `no answer in ${timeoutMs / 1000} seconds`;
	if (code === "ENOBUFS") return code;
	const said = String(stderr ?? "")
		.split(/[\r\n\u2028\u2029]/)
		.map((line) => line.trim())
		.find((line) => line !== "")
		?.replace(/\b(gh[a-z]_|github_pat_)\w+/g, "***")
		.replace(/\/\/[^/\s@]+@/g, "//")
		.replace(/\?[^\s"]*/g, "");
	if (!said) {
		if (signal) return `stopped by ${signal}`;
		if (status !== null) return `exit status ${status}`;
		return code ?? NO_REASON;
	}
	const cut = said.slice(0, REASON_CHARS);
	// gh puts the HTTP status last, where a long message would lose it.
	const http = said.match(/\(HTTP \d{3}\)/)?.[0];
	return http && !cut.includes(http)
		? `${said.slice(0, REASON_CHARS - http.length - 1)} ${http}`
		: cut;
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

/** The jq object that makes a REST pull request a `PullDetails`. */
const PULL_FIELDS =
	"{number,title,head:.head.ref,base:.base.ref,state,mergedAt:.merged_at,sameRepo:(.head.repo.full_name == .base.repo.full_name),draft,author:.user.login,createdAt:.created_at,sha:.head.sha,url:.html_url,labels:[.labels[]?.name],headRepo:.head.repo.full_name}";

export function listPulls(repoRoot: string): PullDetails[] {
	return ghList(
		repoRoot,
		"repos/{owner}/{repo}/pulls?state=all&per_page=100",
		`.[] | ${PULL_FIELDS}`,
	);
}

export function readPull(repoRoot: string, number: number): PullDetails {
	const [pr] = ghList<PullDetails>(
		repoRoot,
		`repos/{owner}/{repo}/pulls/${number}`,
		PULL_FIELDS,
	);
	if (!pr) throw new ReadError("gh returned no pull request");
	return pr;
}
