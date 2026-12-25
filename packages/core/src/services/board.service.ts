import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
	type BudgetConfig,
	parseBudgetConfig,
} from "../usage-capture/budget-config.js";

const execFileAsync = promisify(execFile);

const REPO = "AWM-Development/QuestLog";
const TICKET_CACHE_TTL_MS = 60 * 1000;

export type TicketStatus =
	| "gated"
	| "backlog"
	| "queue"
	| "in-progress"
	| "done"
	| "blocked";

const STATUS_BY_FOLDER: Record<string, TicketStatus> = {
	gated: "gated",
	backlog: "backlog",
	queue: "queue",
	"in-progress": "in-progress",
	done: "done",
	blocked: "blocked",
};

export interface TicketCard {
	id: string;
	title: string;
	priority: string | null;
	complexityTier: string | null;
	blockedOn: string | null;
	gatedOn: string | null;
	branch: string | null;
	scopeExcerpt: string | null;
	status: TicketStatus;
	path: string;
}

const SCOPE_EXCERPT_MAX_LENGTH = 160;

/**
 * `TICKET_SPEC.md`'s field set, plus `Branch`/`Scope` themselves. Replaces
 * the old "capitalized word ending in a colon" shape heuristic, which could
 * misfire on a hard-wrapped `Scope:` line that merely looked like a field
 * header (e.g. "Note: fall back to null.") and silently truncate early.
 */
const TOP_LEVEL_FIELDS = [
	"Milestone ref",
	"Complexity tier",
	"Strategy-gate flag",
	"Priority",
	"Blocked on",
	"Gated on",
	"Branch",
	"Context files",
	"Mockup",
	"Runner",
	"Model",
	"Scope",
	"Out of scope",
	"Iteration cap",
	"Definition of done includes",
] as const;

const FIELD_START_PATTERN = new RegExp(
	`^(${TOP_LEVEL_FIELDS.join("|")})(?:\\s*\\([^)]*\\))?:[ \\t]*`,
	"gm",
);

/**
 * One pass over the ticket file, keyed by field name — replaces separately
 * calling `matchField` per field and `extractScopeExcerpt` for `Scope:`.
 * A field's raw value is the text between its own label and the next
 * recognized one (or EOF); callers decide whether to take the first line or
 * the whole span.
 */
function parseAllFields(content: string): Map<string, string> {
	const matches = [...content.matchAll(FIELD_START_PATTERN)];
	const fields = new Map<string, string>();
	for (let i = 0; i < matches.length; i++) {
		const match = matches[i];
		const name = match?.[1];
		if (!match || !name || fields.has(name)) continue;
		const valueStart = match.index + match[0].length;
		const valueEnd = matches[i + 1]?.index ?? content.length;
		fields.set(name, content.slice(valueStart, valueEnd));
	}
	return fields;
}

/** A single-line field's value is just the first line of its raw span, trimmed. */
function singleLineValue(raw: string | undefined): string | null {
	const firstLine = raw?.split("\n", 1)[0]?.trim();
	return firstLine || null;
}

/** Unlike single-line fields, `Scope:`'s raw span is multi-line — collapse and truncate at a word boundary instead of just trimming. */
function scopeExcerptValue(raw: string | undefined): string | null {
	const collapsed = raw?.trim().replace(/\s+/g, " ");
	if (!collapsed) return null;
	if (collapsed.length <= SCOPE_EXCERPT_MAX_LENGTH) return collapsed;

	const cut = collapsed.slice(0, SCOPE_EXCERPT_MAX_LENGTH);
	const lastSpace = cut.lastIndexOf(" ");
	const truncated = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
	return `${truncated}…`;
}

/**
 * Derives a card's pipeline status from its path's top-level `Docs/tickets/`
 * folder. `gated/resolved/...` deliberately does not map to "gated" — a
 * resolved gate's ticket copy (if any) is inert, not a real board status
 * (ticket's Scope: "gated maps to a Gated status only for files directly
 * under Docs/tickets/gated/, not gated/resolved/").
 */
function deriveStatus(path: string): TicketStatus | null {
	const match = path.match(/^Docs\/tickets\/([^/]+)\/(.+\.md)$/);
	if (!match) return null;
	const [, folder, rest] = match;
	if (!folder || !rest) return null;
	if (folder === "gated" && rest.startsWith("resolved/")) return null;
	return STATUS_BY_FOLDER[folder] ?? null;
}

/**
 * Parses one ticket (or gate-stub) file's raw content + its repo-relative
 * path into a board card, or `null` when the file isn't a card: a gate-stub
 * (`# G-### — ...` header, no `T-###` ticket header — ticket-writer/`/ungate`
 * file these directly under `Docs/tickets/gated/`, see `GATE_SPEC.md`) or a
 * file outside the six pipeline folders this board tracks.
 */
export function parseTicketFile(
	content: string,
	path: string,
): TicketCard | null {
	const status = deriveStatus(path);
	if (!status) return null;

	const titleMatch = content.match(/^#\s+(T-\d+)\s+—\s+(.+)$/m);
	if (!titleMatch?.[1] || !titleMatch[2]) return null;
	const [, id, title] = titleMatch;
	const fields = parseAllFields(content);

	return {
		id,
		title: title.trim(),
		priority: singleLineValue(fields.get("Priority")),
		complexityTier: singleLineValue(fields.get("Complexity tier")),
		blockedOn: singleLineValue(fields.get("Blocked on")),
		gatedOn: singleLineValue(fields.get("Gated on")),
		branch: singleLineValue(fields.get("Branch")),
		scopeExcerpt: scopeExcerptValue(fields.get("Scope")),
		status,
		path,
	};
}

/** Runs the `gh` CLI and parses its stdout as JSON — injected everywhere below so tests never shell out for real. Same shape as `packages/observability/src/diff-stat-sync.ts`'s `GhRunner` (not imported cross-package — `packages/core` doesn't depend on `packages/observability`, and this is a ~5-line duplication, not worth a new shared module for). */
export type GhRunner = (args: string[]) => Promise<unknown>;

export const runGh: GhRunner = async (args) => {
	// The full issue listing is far past the default 1 MiB.
	const { stdout } = await execFileAsync("gh", args, {
		maxBuffer: 64 * 1024 * 1024,
	});
	return JSON.parse(stdout);
};

interface GitTreeEntry {
	path: string;
	type: string;
}

interface GitTreeResponse {
	tree: GitTreeEntry[];
}

interface GitContentResponse {
	content: string; // base64
}

async function fetchFile(gh: GhRunner, path: string): Promise<string> {
	const response = (await gh([
		"api",
		`repos/${REPO}/contents/${path}?ref=develop`,
	])) as GitContentResponse;
	return Buffer.from(response.content, "base64").toString("utf-8");
}

/**
 * Fetches every `Docs/tickets/**\/*.md` file's raw content from GitHub's API
 * against `develop`, via `gh api` (this repo's established gh-CLI-over-a-
 * hand-rolled-client convention, `diff-stat-sync.ts`) rather than the raw
 * REST endpoints the ticket names as a fallback — `gh` is already assumed
 * available in this environment (`EXECUTOR_ROUTINE.md`).
 */
async function fetchTicketFiles(
	gh: GhRunner,
): Promise<{ path: string; content: string }[]> {
	const treeResponse = (await gh([
		"api",
		`repos/${REPO}/git/trees/develop?recursive=1`,
	])) as GitTreeResponse;

	const ticketPaths = treeResponse.tree
		.filter((entry) => entry.type === "blob")
		.map((entry) => entry.path)
		.filter((path) => path.startsWith("Docs/tickets/") && path.endsWith(".md"));

	return Promise.all(
		ticketPaths.map(async (path) => ({
			path,
			content: await fetchFile(gh, path),
		})),
	);
}

interface Issue {
	number: number;
	title: string;
	user: { login: string } | null;
	labels: { name: string }[];
	state: string;
	body: string | null;
	html_url: string;
	pull_request?: unknown;
}

async function fetchIssuePages(gh: GhRunner, path: string): Promise<Issue[]> {
	// `--slurp` wraps the pages in one array, so the output stays valid JSON.
	const pages = (await gh([
		"api",
		"--paginate",
		"--slurp",
		`repos/${REPO}/${path}`,
	])) as Issue[][];
	return pages.flat();
}

// The label and id rules of `packages/ci/src/issues.ts`, repeated because product code can't import `packages/ci`.
const TITLE_ID_PATTERN = /^T-(\d+)\b\s*(?:[—–:-]\s*)?/;

function labelValue(issue: Issue, kind: string): string | null {
	const values = issue.labels
		.map((label) => label.name)
		.filter((name) => name.startsWith(`${kind}:`))
		.map((name) => name.slice(kind.length + 1));
	if (values.length > 1) {
		throw new Error(
			`issue #${issue.number} has more than one ${kind}: label (${values.join(", ")})`,
		);
	}
	return values[0] ?? null;
}

function issueId(issue: Issue): string {
	const id = issue.title.match(TITLE_ID_PATTERN)?.[1];
	return `T-${id ?? issue.number}`;
}

/** The repo is public: anyone can open an issue. */
function isByAuthor(issue: Issue, ticketAuthor: string): boolean {
	return issue.user?.login.toLowerCase() === ticketAuthor.toLowerCase();
}

function isTicket(issue: Issue, ticketAuthor: string): boolean {
	return (
		!issue.pull_request &&
		isByAuthor(issue, ticketAuthor) &&
		!/^G-\d+\b/.test(issue.title) &&
		!issue.labels.some((label) => label.name.startsWith("gate:"))
	);
}

const STATUS_BY_LABEL: Record<string, TicketStatus> = {
	ready: "queue",
	"in-progress": "in-progress",
	blocked: "blocked",
	gated: "gated",
};

async function issueToCard(
	gh: GhRunner,
	issue: Issue,
	ticketAuthor: string,
): Promise<TicketCard> {
	const id = issueId(issue);
	const title = issue.title.replace(/[\r\n\u2028\u2029]+/g, " ");
	const fields = parseAllFields(issue.body ?? "");
	const label = labelValue(issue, "status");
	let status: TicketStatus =
		issue.state === "closed"
			? "done"
			: (STATUS_BY_LABEL[label ?? ""] ?? "backlog");

	let blockedOn: string | null = null;
	if (status === "queue") {
		const blockers = await fetchIssuePages(
			gh,
			`issues/${issue.number}/dependencies/blocked_by?per_page=100`,
		);
		// An open blocker counts whoever opened it, but only the ticket author's title is trusted to name it.
		const open = blockers
			.filter((blocker) => blocker.state === "open")
			.map((blocker) =>
				isByAuthor(blocker, ticketAuthor)
					? issueId(blocker)
					: `T-${blocker.number}`,
			);
		if (open.length > 0) {
			status = "backlog";
			blockedOn = open.join(",");
		}
	}

	return {
		id,
		title: title.replace(TITLE_ID_PATTERN, "").trim() || id,
		priority: labelValue(issue, "priority"),
		complexityTier: labelValue(issue, "tier"),
		blockedOn,
		gatedOn: singleLineValue(fields.get("Gated on")),
		branch: singleLineValue(fields.get("Branch")),
		scopeExcerpt: scopeExcerptValue(fields.get("Scope")),
		status,
		path: issue.html_url,
	};
}

/** Where tickets live is a setting on `develop` (G-059). Empty content means `files`; a missing file makes the `gh` call fail. */
async function fetchBudgetConfig(gh: GhRunner): Promise<BudgetConfig | null> {
	const content = await fetchFile(gh, "Docs/tickets/budget.json");
	return content ? parseBudgetConfig(content) : null;
}

async function fetchCards(gh: GhRunner): Promise<TicketCard[]> {
	const config = await fetchBudgetConfig(gh);
	if (config?.ticketSource !== "issues") {
		const files = await fetchTicketFiles(gh);
		return files
			.map(({ path, content }) => parseTicketFile(content, path))
			.filter((card): card is TicketCard => card !== null);
	}

	const { ticketAuthor } = config;
	// Keeps other logins' issues from counting against `runGh`'s buffer; `isTicket` still checks each one.
	const issues = await fetchIssuePages(
		gh,
		`issues?state=all&per_page=100&creator=${encodeURIComponent(ticketAuthor)}`,
	);
	return Promise.all(
		issues
			.filter((issue) => isTicket(issue, ticketAuthor))
			.map((issue) => issueToCard(gh, issue, ticketAuthor)),
	);
}

export interface BoardService {
	list(now?: () => number): Promise<TicketCard[]>;
}

/**
 * Builds a `board.list` data source with its own private ~60s TTL cache
 * (ticket's Scope) so repeated calls within the window don't re-hit the
 * GitHub API. A factory rather than module-level state — `boardService`
 * below is the one long-lived instance the router uses; tests build their
 * own instance per-test instead of sharing (and polluting) cache state.
 * `now` is injectable per call so tests can control TTL expiry without real
 * timers.
 */
export function createBoardService(gh: GhRunner = runGh): BoardService {
	let cache: { cards: TicketCard[]; fetchedAt: number } | null = null;

	return {
		async list(now: () => number = Date.now): Promise<TicketCard[]> {
			const currentTime = now();
			if (cache && currentTime - cache.fetchedAt < TICKET_CACHE_TTL_MS) {
				return cache.cards;
			}

			const cards = await fetchCards(gh);

			cache = { cards, fetchedAt: currentTime };
			return cards;
		},
	};
}

/** The singleton instance `board.ts` (the tRPC router) calls through. */
export const boardService = createBoardService();
