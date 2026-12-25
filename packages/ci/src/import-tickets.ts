// Moves tickets and gates onto GitHub issues (G-059). Dry run unless given
// --write and --repo. Running it again plans from what GitHub then has, which
// is also how a cut-off run resumes. Dual-mode (.claude/rules/scripts.md Shape 1).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseBlockedOn, parseGatedOn } from "./gate-guard.js";
import {
	isEntryPoint,
	resolveRepoRoot,
	ticketPriority,
} from "./guard-utils.js";
import {
	type IssueTicket,
	LABEL_KINDS,
	type LabelKind,
	listBlockers,
	listIssueTickets,
} from "./issues.js";
import {
	type PullDetails,
	TICKET_BRANCH_RE,
	commandLines,
	ghList,
	listPulls,
	ticketOf,
} from "./pulls.js";

const FOLDERS = [
	"queue",
	"backlog",
	"in-progress",
	"blocked",
	"done",
	"gated",
] as const;
type Folder = (typeof FOLDERS)[number];

const VOCABULARY: Record<LabelKind, readonly string[]> = {
	priority: ["P0", "P1", "P2"],
	tier: ["XS", "S", "M", "L", "D"],
	model: ["sonnet", "haiku"],
	status: ["ready", "gated", "blocked", "in-progress"],
	gate: ["design", "strategy"],
};
const ALLOWED_LABELS = new Set(
	LABEL_KINDS.flatMap((kind) => VOCABULARY[kind].map((v) => `${kind}:${v}`)),
);

/** At least this long between writes. */
const WRITE_GAP_MS = 1000;
/** A longer `retry-after` ends the run instead. */
const MAX_WAIT_SECONDS = 300;
const MAX_RETRIES = 3;

const REPO = "repos/{owner}/{repo}";
const ISSUE_ID_RE = /^([TG])-(\d+)\b/;
const MILESTONE_DOC_RE = /MILESTONES_(?:BUGS|V\d+(?:_\d+)?(?:_MCP)?)\.md/g;
/** A task's own line in a milestone doc: `- [x] **M-OBS.1 — ...`. */
const MILESTONE_TASK_RE = /^- \[[ xX]\] \*\*(M-[A-Z]+\.\d+[a-z]?)\b/gm;
const FENCE_RE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})/;

export interface SourceFile {
	folder: Folder;
	name: string;
	content: string;
	/** The day git first saw the file in `done/`. */
	addedOn?: string;
}

export interface Sources {
	files: SourceFile[];
	/** Basenames under `Docs/milestones/`. */
	milestoneDocs: string[];
	/** The doc that lists each `M-X.1` task. */
	milestoneTasks?: Record<string, string>;
}

interface Ref {
	number: number;
	/** The database id, which the dependency endpoint takes. */
	id: number;
	labels: string[];
	milestone: string | null;
	state: string;
	pullRequest: boolean;
}

export interface ImportState {
	/** The login running the import. */
	viewer: string;
	/** Every issue, whoever opened it. */
	issues: IssueTicket[];
	/** Every issue and PR. */
	refs: Ref[];
	labels: string[];
	milestones: { number: number; title: string; state: string }[];
	/** By issue number, the ids it is already blocked by. */
	blockers: Record<number, string[]>;
	pulls: PullDetails[];
}

export type Write =
	| { kind: "create-label"; name: string }
	| { kind: "create-milestone"; title: string }
	| {
			kind: "create-issue";
			id: string;
			title: string;
			body: string;
			labels: string[];
			milestone?: string;
	  }
	| {
			kind: "update-issue";
			id: string;
			title?: string;
			body?: string;
			milestone?: string;
	  }
	| { kind: "label-issue"; id: string; labels: string[] }
	| { kind: "unlabel-issue"; id: string; label: string }
	| { kind: "close-issue"; id: string; reason: "completed" | "not_planned" }
	| { kind: "reopen-issue"; id: string }
	| { kind: "label-pr"; number: number; labels: string[] }
	| { kind: "milestone-pr"; number: number; milestone: string }
	| { kind: "add-dependency"; id: string; blocker: string }
	| { kind: "close-milestone"; title: string };

export interface Plan {
	writes: Write[];
	noMilestone: string[];
	problems: string[];
	/** Numbers of other accounts' issues that carry one of these ids. */
	skipped: number[];
}

export interface ApiResponse {
	status: number;
	headers: Record<string, string>;
	body: unknown;
}

export interface ImportApi {
	/** `blockedIds` are the tickets whose existing dependencies matter. */
	readState(blockedIds: string[]): ImportState;
	send(
		method: string,
		path: string,
		body?: Record<string, unknown>,
	): ApiResponse;
}

/** Splits markdown into its fenced code and the text around it. */
function fencedParts(markdown: string): { code: boolean; text: string }[] {
	const parts: { code: boolean; text: string }[] = [];
	let fence = "";
	for (const line of markdown.split("\n")) {
		const marker = line.match(FENCE_RE)?.[1] ?? "";
		const code = fence !== "" || marker !== "";
		if (fence === "") fence = marker;
		else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
		const last = parts.at(-1);
		if (last?.code === code) last.text += `\n${line}`;
		else parts.push({ code, text: line });
	}
	return parts;
}

/** Puts every `@name` outside code in backticks, so GitHub notifies nobody. */
export function backtickMentions(markdown: string): string {
	// A code span can't cross a blank line, list item, heading, row or quote.
	const blockStart = /(\n(?=[ \t]*(?:\n|[-*+] |\d+\. |#|\||>)))/;
	const codeSpan = /((?<!`)(`+)(?!`)[\s\S]*?(?<!`)\2(?!`))/;
	const mention = /(?<![\w`/])@[A-Za-z\d][\w-]*(?:\/[\w-]+)*/g;
	const wrap = (block: string) =>
		block
			.split(codeSpan)
			// Each match adds two parts: the span, then its backtick run.
			.map((part, i) =>
				i % 3 === 0 ? part.replace(mention, "`$&`") : i % 3 === 1 ? part : "",
			)
			.join("");
	return fencedParts(markdown)
		.map(({ code, text }) =>
			code ? text : text.split(blockStart).map(wrap).join(""),
		)
		.join("\n");
}

interface Wanted {
	id: string;
	title: string;
	body: string;
	fields: Partial<Record<LabelKind, string>>;
	milestone?: string;
	closedAs?: "completed" | "not_planned";
	blockedOn: string[];
	pulls: number[];
}

const milestoneTitle = (doc: string) => {
	const [, major, minor] = doc.match(/_V(\d+)(?:_(\d+))?/) ?? [];
	if (major === undefined) return "Bugs";
	return minor === undefined ? `v${major}` : `v${major}.${minor}`;
};

/** A header field's text, or undefined when the file has no such line. */
function field(prose: string, name: string): string | undefined {
	return prose
		.match(
			new RegExp(`^[ \\t*_]*${name}[*_]*[ \\t]*:[*_ \\t]*(.*)$`, "im"),
		)?.[1]
		?.trim();
}

/**
 * The doc a `Milestone ref:` names, by file or by task id, unless the ref says
 * there is none.
 */
function milestoneOf(
	prose: string,
	{ milestoneDocs, milestoneTasks = {} }: Sources,
): string | undefined {
	const paragraph = prose.match(
		/^Milestone ref:([\s\S]*?)(?:\n\s*\n|$(?![\s\S]))/m,
	);
	const text = paragraph?.[1]?.replace(/^[\s*`]+/, "") ?? "";
	if (/^(none|n\/a|ad hoc|cross-cutting)\b/i.test(text)) return undefined;
	const doc =
		text.match(MILESTONE_DOC_RE)?.find((n) => milestoneDocs.includes(n)) ??
		milestoneTasks[text.match(/^M-[A-Z]+\.\d+[a-z]?/)?.[0] ?? ""];
	return doc === undefined ? undefined : milestoneTitle(doc);
}

/** The merged PRs that carried a ticket: by branch, or failing that by title. */
function mergedPulls(pulls: PullDetails[], id: string): PullDetails[] {
	const merged = pulls
		.filter((pr) => pr.sameRepo && pr.mergedAt !== null && ticketOf(pr) === id)
		.sort((a, b) => a.number - b.number);
	const byBranch = merged.filter((pr) => TICKET_BRANCH_RE.test(pr.head));
	return byBranch.length > 0 ? byBranch : merged;
}

/** What one file should look like as an issue. */
function wanted(
	file: SourceFile,
	id: string,
	sources: Sources,
	pulls: PullDetails[],
	problems: string[],
): Wanted {
	const complain = (what: string) => problems.push(`${id}: ${what}`);
	const lines = file.content.replaceAll("\r\n", "\n").split("\n");
	const heading = lines[0]?.match(/^# [TG]-\d+\s*[—–:-]\s*(.+)$/)?.[1]?.trim();
	if (heading === undefined) complain(`no "# ${id} — title" heading`);
	const name = heading ?? file.name.replace(/^[TG]-\d+-|\.md$/g, "");
	const text = (heading === undefined ? lines : lines.slice(1))
		.join("\n")
		.trim();
	// Fields quoted inside code are examples, not this file's.
	const prose = fencedParts(text)
		.filter((part) => !part.code)
		.map((part) => part.text)
		.join("\n");

	const fields: Wanted["fields"] = {};
	/** Takes the known value a field starts with; prose may follow it. */
	const read = (kind: LabelKind, label: string, value: string | undefined) => {
		if (value === undefined) return;
		const known = VOCABULARY[kind].find((v) =>
			new RegExp(`^${v}(?![\\w-])`, "i").test(value),
		);
		if (known === undefined) {
			complain(`unreadable ${label} "${value}", no ${kind} label`);
		} else fields[kind] = known;
	};
	const isGate = file.folder === "gated";
	if (isGate) {
		const type = field(prose, "Gate type");
		read("gate", "Gate type", type?.replace(/^\W+/u, ""));
		if (type === undefined) complain("no Gate type");
	} else {
		read(
			"priority",
			"Priority",
			ticketPriority(text) ?? field(prose, "Priority"),
		);
		read("tier", "Complexity tier", field(prose, "Complexity tier"));
		read("model", "Model", field(prose, "Model"));
		if (file.folder !== "done") {
			fields.status =
				parseGatedOn(prose) !== null
					? "gated"
					: file.folder === "blocked" || file.folder === "in-progress"
						? file.folder
						: "ready";
		}
	}

	const issue: Wanted = {
		id,
		title: `${id} — ${name}`,
		body: backtickMentions(text),
		fields,
		milestone: milestoneOf(prose, sources),
		// A line may name a blocker again while saying why.
		blockedOn: [...new Set(parseBlockedOn(prose))].filter(
			(blocker) => blocker !== id,
		),
		pulls: [],
	};
	if (file.folder === "done") {
		const wontFix = /WON'?’?T FIX$/i.test(name);
		issue.closedAs = wontFix ? "not_planned" : "completed";
		const merged = mergedPulls(pulls, id);
		issue.pulls = merged.map((pr) => pr.number);
		const date =
			merged
				.map((pr) => pr.mergedAt ?? "")
				.sort()
				.at(-1)
				?.slice(0, 10) ?? file.addedOn;
		const footer = [
			date === undefined ? "" : `${wontFix ? "Closed" : "Shipped"}: ${date}`,
			merged.length === 0
				? ""
				: `Shipped in ${issue.pulls.map((n) => `#${n}`).join(", ")}`,
		].filter(Boolean);
		if (date === undefined) complain("no ship date");
		if (footer.length > 0) issue.body += `\n\n---\n\n${footer.join("\n")}`;
	}
	return issue;
}

const labelsOf = (fields: Wanted["fields"]) =>
	LABEL_KINDS.flatMap((kind) =>
		fields[kind] === undefined ? [] : [`${kind}:${fields[kind]}`],
	);

/** Tickets by number, then gates by number. */
function byNumber(a: string, b: string): number {
	const [, left = "", m = ""] = a.match(ISSUE_ID_RE) ?? [];
	const [, right = "", n = ""] = b.match(ISSUE_ID_RE) ?? [];
	return right.localeCompare(left) || Number(m) - Number(n);
}

/** Whether the account running the import opened it. */
const isOwn = (state: ImportState, issue: IssueTicket) =>
	issue.author.toLowerCase() === state.viewer.toLowerCase();

/** This account's issues by the id their title starts with. */
function ownIssues(state: ImportState, problems: string[]) {
	const own = new Map<string, IssueTicket>();
	const mine = state.issues
		.filter((issue) => isOwn(state, issue))
		.sort((a, b) => a.issueNumber - b.issueNumber);
	for (const issue of mine) {
		const id = issue.title.match(ISSUE_ID_RE)?.[0];
		if (id === undefined) continue;
		const first = own.get(id);
		if (first === undefined) own.set(id, issue);
		else {
			problems.push(
				`${id}: issues #${first.issueNumber} and #${issue.issueNumber} both have it; only the first is updated`,
			);
		}
	}
	return own;
}

/** The writes that bring one existing issue up to date. */
function updates(want: Wanted, has: IssueTicket): Write[] {
	const writes: Write[] = [];
	const { id } = want;
	const clean = (body: string) => body.replaceAll("\r\n", "\n").trim();
	const patch = {
		...(has.title === want.title ? {} : { title: want.title }),
		...(clean(has.body) === clean(want.body) ? {} : { body: want.body }),
		...(want.milestone === undefined || has.milestone === want.milestone
			? {}
			: { milestone: want.milestone }),
	};
	if (Object.keys(patch).length > 0) {
		writes.push({ kind: "update-issue", id, ...patch });
	}
	const add: Wanted["fields"] = {};
	for (const kind of LABEL_KINDS) {
		const value = want.fields[kind];
		if (has[kind] === value) continue;
		// A label the file says nothing about stays, but a finished ticket has no
		// status.
		const stale = value !== undefined || (kind === "status" && want.closedAs);
		if (has[kind] !== undefined && stale) {
			writes.push({
				kind: "unlabel-issue",
				id,
				label: `${kind}:${has[kind]}`,
			});
		}
		if (value !== undefined) add[kind] = value;
	}
	const labels = labelsOf(add);
	if (labels.length > 0) writes.push({ kind: "label-issue", id, labels });
	if (want.closedAs === undefined) {
		if (has.state === "closed") writes.push({ kind: "reopen-issue", id });
	} else if (has.state !== "closed" || has.stateReason !== want.closedAs) {
		writes.push({ kind: "close-issue", id, reason: want.closedAs });
	}
	return writes;
}

/** Labels and a milestone for a ticket's PRs, never replacing either. */
function pullWrites(wants: Wanted[], state: ImportState): Write[] {
	return wants.flatMap((want) =>
		want.pulls.flatMap((number) => {
			const ref = state.refs.find((r) => r.number === number);
			const has = ref?.labels ?? [];
			const labels = labelsOf(want.fields).filter(
				(label) => !has.some((l) => l.startsWith(`${label.split(":")[0]}:`)),
			);
			const writes: Write[] = [];
			if (labels.length > 0) {
				writes.push({ kind: "label-pr", number, labels });
			}
			if (want.milestone !== undefined && !ref?.milestone) {
				writes.push({
					kind: "milestone-pr",
					number,
					milestone: want.milestone,
				});
			}
			return writes;
		}),
	);
}

export function planImport(sources: Sources, state: ImportState): Plan {
	const problems: string[] = [];
	const byId = new Map<string, Wanted>();
	for (const file of sources.files) {
		const id = file.name.match(/^[TG]-\d+/)?.[0];
		if (id === undefined) continue;
		if (byId.has(id)) {
			problems.push(`${id}: two files have it; ${file.name} is skipped`);
			continue;
		}
		byId.set(id, wanted(file, id, sources, state.pulls, problems));
	}
	const wants = [...byId.values()].sort((a, b) => byNumber(a.id, b.id));
	const own = ownIssues(state, problems);

	const skipped = state.issues
		.filter(
			(issue) =>
				!isOwn(state, issue) &&
				byId.has(issue.title.match(ISSUE_ID_RE)?.[0] ?? ""),
		)
		.map((issue) => issue.issueNumber);

	const writes: Write[] = [];
	const labels = new Set(state.labels.map((label) => label.toLowerCase()));
	for (const name of ALLOWED_LABELS) {
		if (!labels.has(name.toLowerCase())) {
			writes.push({ kind: "create-label", name });
		}
	}
	const titles = sources.milestoneDocs.map(milestoneTitle);
	for (const title of titles) {
		if (!state.milestones.some((m) => m.title === title)) {
			writes.push({ kind: "create-milestone", title });
		}
	}
	for (const want of wants) {
		const has = own.get(want.id);
		if (has) {
			writes.push(...updates(want, has));
			continue;
		}
		const { id, title, body, milestone, closedAs } = want;
		writes.push({
			kind: "create-issue",
			id,
			title,
			body,
			labels: labelsOf(want.fields),
			milestone,
		});
		if (closedAs) {
			writes.push({ kind: "close-issue", id, reason: closedAs });
		}
	}
	writes.push(...pullWrites(wants, state));
	for (const { id, blockedOn } of wants) {
		const number = own.get(id)?.issueNumber;
		const had = number === undefined ? [] : (state.blockers[number] ?? []);
		for (const blocker of blockedOn) {
			if (had.includes(blocker)) continue;
			if (byId.has(blocker) || own.has(blocker)) {
				writes.push({ kind: "add-dependency", id, blocker });
			} else {
				problems.push(`${id}: blocked on ${blocker}, which has no issue`);
			}
		}
	}

	// A milestone's issues and PRs as they will be, this import's and others'.
	const imported = new Set(wants.map((w) => own.get(w.id)?.issueNumber));
	for (const title of titles) {
		if (state.milestones.some((m) => m.title === title && m.state !== "open")) {
			continue;
		}
		const closed = [
			...wants
				.filter((w) => (w.milestone ?? own.get(w.id)?.milestone) === title)
				.map((w) => w.closedAs !== undefined),
			...state.refs
				.filter((r) => r.milestone === title && !imported.has(r.number))
				.map((r) => r.state === "closed"),
		];
		if (closed.length > 0 && closed.every(Boolean)) {
			writes.push({ kind: "close-milestone", title });
		}
	}

	return {
		writes,
		noMilestone: wants
			.filter((w) => w.milestone === undefined)
			.map((w) => w.id),
		problems,
		skipped,
	};
}

function describe(write: Write): string {
	switch (write.kind) {
		case "create-label":
			return `create label ${write.name}`;
		case "create-milestone":
			return `create milestone ${write.title}`;
		case "create-issue":
			return `create issue ${write.title} [${write.labels.join(", ")}] (milestone ${write.milestone ?? "none"})`;
		case "update-issue": {
			const { kind, id, ...changes } = write;
			return `update issue ${id} (${Object.keys(changes).join(", ")})`;
		}
		case "label-issue":
			return `add labels to ${write.id}: ${write.labels.join(", ")}`;
		case "unlabel-issue":
			return `remove label from ${write.id}: ${write.label}`;
		case "close-issue":
			return `close issue ${write.id} (${write.reason})`;
		case "reopen-issue":
			return `reopen issue ${write.id}`;
		case "label-pr":
			return `add labels to PR #${write.number}: ${write.labels.join(", ")}`;
		case "milestone-pr":
			return `set milestone ${write.milestone} on PR #${write.number}`;
		case "add-dependency":
			return `add dependency ${write.id} blocked by ${write.blocker}`;
		case "close-milestone":
			return `close milestone ${write.title}`;
	}
}

interface Request {
	method: "POST" | "PATCH" | "DELETE";
	path: string;
	body?: Record<string, unknown>;
}

/** The last line of defence: no write names any other label. */
function checked(labels: string[]): string[] {
	const other = labels.find((label) => !ALLOWED_LABELS.has(label));
	if (other !== undefined) {
		throw new Error(`refusing to write the label "${other}"`);
	}
	return labels;
}

/** Turns planned writes into REST calls, learning new numbers as they are made. */
function requester(state: ImportState, send: ImportApi["send"]) {
	const issues = new Map<string, { number: number; id?: number }>();
	const own = ownIssues(state, []);
	for (const [id, { issueNumber }] of own) {
		const ref = state.refs.find((r) => r.number === issueNumber);
		issues.set(id, { number: issueNumber, id: ref?.id });
	}
	const milestones = new Map(state.milestones.map((m) => [m.title, m.number]));
	const known = <T>(value: T | undefined, what: string): T => {
		if (value === undefined) throw new Error(`no ${what} on GitHub`);
		return value;
	};
	const issuePath = (id: string) =>
		`${REPO}/issues/${known(issues.get(id), `issue for ${id}`).number}`;
	const milestone = (title: string) =>
		known(milestones.get(title), `milestone ${title}`);

	const toRequest = (write: Write): Request => {
		const post = (path: string, body: Record<string, unknown>): Request => ({
			method: "POST",
			path,
			body,
		});
		const patch = (path: string, body: Record<string, unknown>): Request => ({
			method: "PATCH",
			path,
			body,
		});
		switch (write.kind) {
			case "create-label":
				return post(`${REPO}/labels`, { name: checked([write.name])[0] });
			case "create-milestone":
				return post(`${REPO}/milestones`, { title: write.title });
			case "create-issue":
				return post(`${REPO}/issues`, {
					title: write.title,
					body: write.body,
					labels: checked(write.labels),
					...(write.milestone === undefined
						? {}
						: { milestone: milestone(write.milestone) }),
				});
			case "update-issue":
				return patch(issuePath(write.id), {
					title: write.title,
					body: write.body,
					...(write.milestone === undefined
						? {}
						: { milestone: milestone(write.milestone) }),
				});
			case "label-issue":
				return post(`${issuePath(write.id)}/labels`, {
					labels: checked(write.labels),
				});
			case "unlabel-issue":
				return {
					method: "DELETE",
					path: `${issuePath(write.id)}/labels/${encodeURIComponent(write.label)}`,
				};
			case "close-issue":
				return patch(issuePath(write.id), {
					state: "closed",
					state_reason: write.reason,
				});
			case "reopen-issue":
				return patch(issuePath(write.id), {
					state: "open",
					state_reason: "reopened",
				});
			case "label-pr":
				return post(`${REPO}/issues/${write.number}/labels`, {
					labels: checked(write.labels),
				});
			case "milestone-pr":
				return patch(`${REPO}/issues/${write.number}`, {
					milestone: milestone(write.milestone),
				});
			case "add-dependency":
				return post(`${issuePath(write.id)}/dependencies/blocked_by`, {
					issue_id: known(
						issues.get(write.blocker)?.id,
						`issue for ${write.blocker}`,
					),
				});
			case "close-milestone":
				return patch(`${REPO}/milestones/${milestone(write.title)}`, {
					state: "closed",
				});
		}
	};

	return (write: Write): ApiResponse => {
		const { method, path, body } = toRequest(write);
		const response = send(method, path, body);
		if (response.status < 300) {
			const made = response.body as { number: number; id: number };
			if (write.kind === "create-issue") issues.set(write.id, made);
			if (write.kind === "create-milestone") {
				milestones.set(write.title, made.number);
			}
		}
		return response;
	};
}

/** How long GitHub asks us to wait, or null if this isn't a rate limit. */
function rateLimitSeconds({ status, headers, body }: ApiResponse) {
	const after = headers["retry-after"];
	const spent = headers["x-ratelimit-remaining"] === "0";
	const limited =
		status === 429 ||
		(status === 403 &&
			(after !== undefined ||
				spent ||
				/rate limit|abuse/i.test(JSON.stringify(body))));
	if (!limited) return null;
	if (after !== undefined) return Number(after);
	const reset = Number(headers["x-ratelimit-reset"]);
	// GitHub asks for a minute when it names no time.
	return spent && reset ? Math.ceil(reset - Date.now() / 1000) : 60;
}

const reason = (error: unknown) =>
	error instanceof Error ? error.message.trim() : String(error);

export interface ImportOptions {
	sources: Sources;
	api: ImportApi;
	write: boolean;
	log: (line: string) => void;
	sleep: (ms: number) => Promise<unknown>;
}

export interface ImportResult {
	ok: boolean;
	done: number;
	left: number;
}

export async function runImport({
	sources,
	api,
	write,
	log,
	sleep,
}: ImportOptions): Promise<ImportResult> {
	const blockedIds = sources.files.flatMap((file) =>
		parseBlockedOn(file.content).length > 0
			? (file.name.match(/^[TG]-\d+/) ?? [])
			: [],
	);
	let state: ImportState;
	try {
		state = api.readState(blockedIds);
	} catch (error) {
		log(`${reason(error)}\nStopped: 0 written. GitHub couldn't be read.`);
		return { ok: false, done: 0, left: 0 };
	}
	const { writes, noMilestone, problems, skipped } = planImport(sources, state);

	for (const planned of writes) log(describe(planned));
	const totals = new Map<string, number>();
	for (const { kind } of writes) totals.set(kind, (totals.get(kind) ?? 0) + 1);
	log(`\n${writes.length} writes`);
	for (const [kind, count] of totals) log(`  ${kind}: ${count}`);
	log(`No milestone (${noMilestone.length}): ${noMilestone.join(", ")}`);
	log(`Not read cleanly (${problems.length}):`);
	for (const problem of problems) log(`  ${problem}`);
	for (const number of skipped) {
		log(
			`Skipped issue #${number}: another account opened it under a ticket's title.`,
		);
	}
	log(
		"GitHub limits how much content can be created per minute and per hour, so writing may take more than one run.",
	);
	if (!write) {
		log("Dry run: nothing was written. Pass --write --repo owner/name.");
		return { ok: true, done: 0, left: writes.length };
	}

	const perform = requester(state, (...args) => api.send(...args));
	let done = 0;
	const stop = (why: string) => {
		const left = writes.length - done;
		log(`\n${why}\nStopped: ${done} written, ${left} left. Run it again.`);
		return { ok: false, done, left };
	};
	try {
		for (const planned of writes) {
			if (done > 0) await sleep(WRITE_GAP_MS);
			let response = perform(planned);
			let wait = rateLimitSeconds(response);
			for (let tries = 0; wait !== null; tries++) {
				if (tries === MAX_RETRIES || wait > MAX_WAIT_SECONDS) {
					return stop(`Rate limit: GitHub asks for ${wait} seconds.`);
				}
				log(`Rate limit: waiting ${wait} seconds.`);
				await sleep(Math.max(wait * 1000, WRITE_GAP_MS));
				response = perform(planned);
				wait = rateLimitSeconds(response);
			}
			if (response.status >= 300) {
				return stop(
					`"${describe(planned)}" got ${response.status}: ${JSON.stringify(response.body)}`,
				);
			}
			done++;
		}
	} catch (error) {
		// A lost connection, say. The next run plans from what did land.
		return stop(reason(error));
	}
	log(`\nWrote ${done}.`);
	return { ok: true, done, left: 0 };
}

/** `gh api -i` output: a status line, headers, a blank line, then the body. */
function parseResponse(output: string): ApiResponse | null {
	const status = output.match(/^HTTP\/\S+ (\d+)/)?.[1];
	if (status === undefined) return null;
	const end = output.match(/\r?\n\r?\n/);
	const head = output.slice(0, end?.index ?? output.length);
	const headers = Object.fromEntries(
		head
			.split(/\r?\n/)
			.slice(1)
			.map((line) => {
				const colon = line.indexOf(":");
				return [
					line.slice(0, colon).toLowerCase(),
					line.slice(colon + 1).trim(),
				];
			}),
	);
	const text = end ? output.slice((end.index ?? 0) + end[0].length).trim() : "";
	return {
		status: Number(status),
		headers,
		body: jsonOrText(text),
	};
}

/** An error page isn't JSON; its status still says what happened. */
function jsonOrText(text: string): unknown {
	if (text === "") return null;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

/** GitHub through `gh`, which fills {owner} and {repo} from GH_REPO. */
function ghApi(repoRoot: string): ImportApi {
	return {
		readState(blockedIds) {
			const [viewer = ""] = commandLines(repoRoot)("gh", [
				"api",
				"user",
				"--jq",
				".login",
			]);
			if (viewer === "") throw new Error("gh can't say who is signed in");
			const issues = listIssueTickets(repoRoot);
			const state: ImportState = {
				viewer,
				issues,
				refs: ghList(
					repoRoot,
					`${REPO}/issues?state=all&per_page=100`,
					'.[] | {number,id,labels:[.labels[].name],milestone:.milestone.title,state,pullRequest:has("pull_request")}',
				),
				labels: ghList<{ name: string }>(
					repoRoot,
					`${REPO}/labels?per_page=100`,
					".[] | {name}",
				).map((label) => label.name),
				milestones: ghList(
					repoRoot,
					`${REPO}/milestones?state=all&per_page=100`,
					".[] | {number,title,state}",
				),
				blockers: {},
				pulls: listPulls(repoRoot),
			};
			for (const [id, issue] of ownIssues(state, [])) {
				if (!blockedIds.includes(id)) continue;
				state.blockers[issue.issueNumber] = listBlockers(
					repoRoot,
					issue.issueNumber,
				);
			}
			return state;
		},
		send(method, path, body) {
			const args = ["api", "-i", "-X", method, path];
			if (body) args.push("--input", "-");
			try {
				const output = execFileSync("gh", args, {
					cwd: repoRoot,
					encoding: "utf-8",
					input: body ? JSON.stringify(body) : "",
					stdio: ["pipe", "pipe", "pipe"],
				});
				const response = parseResponse(output);
				if (response) return response;
				throw new Error(`gh gave no HTTP status for ${method} ${path}`);
			} catch (error) {
				// gh exits 1 on an HTTP error but still prints the response.
				const { stdout } = error as { stdout?: string };
				const response = parseResponse(stdout ?? "");
				if (response) return response;
				throw error;
			}
		},
	};
}

export function loadSources(repoRoot: string): Sources {
	const list = (dir: string) => {
		const path = join(repoRoot, dir);
		return existsSync(path) ? readdirSync(path).sort() : [];
	};
	const addedOn = new Map<string, string>();
	try {
		// Newest first, so the oldest arrival is the one left in the map.
		const lines = commandLines(repoRoot)("git", [
			"log",
			"--diff-filter=AR",
			"--name-only",
			"--format=@%cs",
			"--",
			"Docs/tickets/done",
		]);
		let date = "";
		for (const line of lines) {
			if (line.startsWith("@")) date = line.slice(1);
			else addedOn.set(line, date);
		}
	} catch {
		// No history: the ship date then comes from the PR, or is reported missing.
	}
	const files = FOLDERS.flatMap((folder) => {
		const dir = `Docs/tickets/${folder}`;
		return list(dir)
			.filter((name) => /^[TG]-\d+.*\.md$/.test(name))
			.map((name) => ({
				folder,
				name,
				content: readFileSync(join(repoRoot, dir, name), "utf-8"),
				addedOn: addedOn.get(`${dir}/${name}`),
			}));
	});
	const milestoneDocs = list("Docs/milestones").filter(
		(name) => name.match(MILESTONE_DOC_RE)?.[0] === name,
	);
	const milestoneTasks: Record<string, string> = {};
	for (const doc of milestoneDocs) {
		const text = readFileSync(join(repoRoot, "Docs/milestones", doc), "utf-8");
		for (const [, task = ""] of text.matchAll(MILESTONE_TASK_RE)) {
			milestoneTasks[task] = doc;
		}
	}
	return { files, milestoneDocs, milestoneTasks };
}

export interface MainOptions extends Pick<ImportOptions, "log" | "sleep"> {
	repoRoot: string;
}

const USAGE = "usage: import-tickets.sh [--repo owner/name [--write]]";

export async function main(
	argv: string[],
	{ repoRoot, log, sleep }: MainOptions,
): Promise<number> {
	let write = false;
	let repo: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === "--write") write = true;
		else if (argv[i] === "--repo") {
			repo = argv[++i];
			if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) {
				log(USAGE);
				return 1;
			}
		} else {
			log(`unknown argument "${argv[i]}"\n${USAGE}`);
			return 1;
		}
	}
	if (write && repo === undefined) {
		log(`--write needs --repo\n${USAGE}`);
		return 1;
	}
	// Every read and write fills {owner}/{repo} from this.
	if (repo !== undefined) process.env.GH_REPO = repo;
	const { ok } = await runImport({
		sources: loadSources(repoRoot),
		api: ghApi(repoRoot),
		write,
		log,
		sleep,
	});
	return ok ? 0 : 1;
}

if (isEntryPoint(import.meta.url)) {
	process.exitCode = await main(process.argv.slice(2), {
		repoRoot: resolveRepoRoot(),
		log: (line) => process.stdout.write(`${line}\n`),
		sleep: (ms) => setTimeout(ms),
	});
}
