// Which tickets a night shift may start, and why it leaves out the rest
// (Docs/AUTOPILOT_MANDATE.md §§ 4 and 9). Run by `scripts/start-shift.sh`.
// Tickets come from the files at a git ref, or from issues with their plans at
// that ref (`ticketSource` in budget.json); state comes from GitHub. It writes
// nothing.

import { parseBlockedOn, parseGatedOn } from "./gate-guard.js";
import {
	isEntryPoint,
	readFileAtRef,
	resolveRepoRoot,
	ticketPriority,
} from "./guard-utils.js";
import {
	type IssueTicket,
	SECURITY_REPO,
	bareTitle,
	isGate,
	listBlockers,
	listIssueTickets,
	listOwnIssues,
	oneLine,
	planPath,
	sameLogin,
	ticketConfigAt,
} from "./issues.js";
import { inScope, parseFilesInScope } from "./plan-scope.js";
import {
	type PullDetails,
	type PullRequest,
	commandLines,
	failureReason,
	ghList,
	isPrivateId,
	listPulls,
	ticketInBranch,
} from "./pulls.js";
import { parseContextFiles } from "./scope-guard.js";

const TICKET_DIRS = ["in-progress", "queue", "backlog"] as const;
// Read by a ticket, not changed by it. Only used before the plan exists.
const REFERENCE_RE =
	/^(\.claude\/rules\/|Docs\/(mockups|milestones|tickets\/(queue|backlog|in-progress|done|gated|reports|archive))\/|Docs\/(AUTOPILOT_MANDATE|PATTERNS|DEVELOPMENT_GUIDE|DESIGN_SYSTEM|PRD|ARCHITECTURE))/;
const MIGRATION_PATH_RE = /(^|\/)(migrations|db\/schema)(\/|\.ts$)/;

export interface TicketDoc {
	id: string;
	dir: (typeof TICKET_DIRS)[number];
	content: string;
	// Set for a ticket from an issue; otherwise read out of `content`.
	/** Null when it can't be read. */
	priority?: string | null;
	blockedOn?: string[];
	/** Why this may not run at all. */
	skip?: string;
	/** From the private repo: nothing of its text may be printed. */
	private?: boolean;
	/** A private ticket's, from its label: its text is never read for it. */
	model?: string;
}

export interface PickInput {
	tickets: TicketDoc[];
	/** Listed as skipped, and nothing else: these are not tickets. */
	skipped?: PickResult["skips"];
	doneIds: Set<string>;
	blockedIds: Set<string>;
	prs: (PullRequest & Partial<PullDetails>)[];
	/** Trusted, open public issues before the plan is appended. Absent in file mode. */
	openIssues?: IssueTicket[];
	/** Branch names on origin. */
	branches: string[];
	prFiles: (number: number) => string[];
	branchFiles: (branch: string) => string[];
	/** Tickets this shift may still start, its cap, and those it already has. */
	room: number;
	cap: number;
	started: string[];
	/** Tickets Alex named. */
	named: Set<string>;
	/** When not empty, the only tickets to look at. */
	only: Set<string>;
	/** Pick the tickets with no plan, for `/plan-next`, instead of the planned ones. */
	planMissing: boolean;
	/** How a picked ticket's committed plan has aged; null where that can't be asked. */
	planAge: (id: string) => PlanAge | null;
	/** Why the private tickets couldn't be read. */
	securityUnknown?: string;
}

/** What changed since a plan was last known to be right. */
export type PlanAge = { since: string; changed: string[] } | "unknown";

export interface Pick {
	id: string;
	priority: string;
	model: string;
	title: string;
	files: string[];
	plan: string | null;
	/** Set when the plan has to be checked against the code first. */
	check?: PlanAge;
	private?: boolean;
}

export interface PickResult {
	recovery: Recovery[];
	picks: Pick[];
	skips: { id: string; reason: string }[];
	/** Skipped only for want of a plan: too many for a skip line each. */
	unplanned: string[];
	/** Merged tickets the bookkeeping PR still has to move to done/. */
	toClose: string[];
	/** Merged private tickets still to be labelled `awaiting-release`. */
	toRelease: string[];
	securityUnknown?: string;
}

const field = (content: string, name: string) =>
	content.match(new RegExp(`^${name}:\\s*([\\w-]+)`, "m"))?.[1];
const priority = (t: TicketDoc) =>
	t.priority !== undefined ? t.priority : ticketPriority(t.content);
const isCleanup = (ticket: TicketDoc) =>
	field(ticket.content, "Self-filed") === "cleanup";
const NO_PLAN = "no plan yet";
const interactive = (text: string) =>
	text.includes("NOT ELIGIBLE FOR AUTONOMOUS");
const branchOf = (ticket: TicketDoc | IssueTicket) => {
	if ("body" in ticket) return ticket.body.match(/^Branch:[ \t]*(\S+)/m)?.[1];
	return ticket.private
		? undefined
		: ticket.content.match(/^Branch:\s*(\S+)/m)?.[1];
};
const isFor = (
	branch: string,
	ticket: TicketDoc | IssueTicket,
	id = ticketInBranch(branch),
) => id === ticket.id || branch === branchOf(ticket);
const number = (id: string) => Number(id.slice(2));
const plan = (content: string) =>
	content.match(/^## Plan\b[\s\S]*/m)?.[0].trim() ?? null;

/** The plan's files; before there is one, everything the ticket reads that it might change. */
function ticketFiles(content: string): string[] {
	const planned = parseFilesInScope(content);
	if (planned?.length) return planned;
	return parseContextFiles(content)
		.map((path) => path.replace(/^`+|[`,;:)]+$/g, ""))
		.filter((path) => /[./]/.test(path) && !REFERENCE_RE.test(path));
}

const isMigrationPath = (path: string) =>
	MIGRATION_PATH_RE.test(path) && !path.endsWith(".test.ts");

// A migration can't be made without the schema, and every existing file a ticket
// changes is in its lists, so the paths decide; the word "migration" doesn't.
const isMigrationTicket = (content: string) =>
	ticketFiles(content).some(
		(entry) =>
			isMigrationPath(entry) ||
			// A glob or directory in a plan can cover them without naming them.
			inScope("packages/core/src/db/schema/tables.ts", [entry]) ||
			inScope("packages/core/src/db/migrations/next.sql", [entry]),
	);

const GLOB_RE = /[*?{]/;
const isFolder = (path: string) => !/\.[^/]*$/.test(path);
const literalStart = (path: string) => path.split(GLOB_RE)[0] as string;

/** Two globs, or a glob and a folder, can't be matched: they overlap unless their literal starts rule it out. */
function mayOverlap(a: string, b: string): boolean {
	const unsure = (x: string, y: string) =>
		GLOB_RE.test(x) && (GLOB_RE.test(y) || isFolder(y));
	const [x, y] = [literalStart(a), literalStart(b)];
	return (unsure(a, b) || unsure(b, a)) && (x.startsWith(y) || y.startsWith(x));
}

/** The listed files that changed since the plan, if any. */
function planCheck(age: PlanAge | null, files: string[]): PlanAge | undefined {
	if (age === null || age === "unknown") return age ?? undefined;
	const changed = age.changed.filter((path) => inScope(path, files));
	return changed.length > 0 ? { since: age.since, changed } : undefined;
}

/** The first path in `files` that is, holds, sits under or may match one in `others`. */
function sharedFile(files: string[], others: string[]): string | undefined {
	const within = (a: string, b: string) =>
		inScope(a, [b]) || a.startsWith(b.endsWith("/") ? b : `${b}/`);
	return files.find((a) =>
		others.some((b) => within(a, b) || within(b, a) || mayOverlap(a, b)),
	);
}

interface InFlight {
	name: string;
	/** The ticket, or the PR where none is named. */
	id: string;
	files: string[];
	migration: boolean;
}

interface Recovery {
	id: string;
	claimants: string[];
	branch: string;
	pr?: number;
	action: "hold" | "review-only" | "defer";
	reason: string;
}

function recoveryDecisions(
	{ openIssues, branches }: PickInput,
	open: PickInput["prs"],
): Recovery[] {
	if (!openIssues) return [];
	const recoveryId = (branch: string) => {
		const cloud = branch.match(/^claude\/t-(\d+)-/)?.[1];
		return cloud ? `T-${cloud}` : ticketInBranch(branch);
	};
	const heads = [...new Set([...branches, ...open.map((pr) => pr.head)])];
	const decisions: Recovery[] = [];
	for (const branch of heads) {
		const branchId = recoveryId(branch);
		if (branchId && isPrivateId(branchId)) continue;
		const issues = openIssues.filter((issue) => isFor(branch, issue, branchId));
		const pilot = issues.find((issue) => issue.milestone === "M-CODEX-PILOT");
		const id = branchId ?? pilot?.id;
		if (!id || (!pilot && !branch.includes("/m-codex-pilot/"))) continue;
		const claimants = issues.map((issue) => issue.id);
		const pulls = open.filter((pr) => pr.head === branch);
		for (const pr of pulls.length ? pulls : [undefined]) {
			const decide = (action: Recovery["action"], reason: string) =>
				decisions.push({
					id,
					claimants,
					branch,
					pr: pr?.number,
					action,
					reason,
				});
			const defer = (reason: string) => decide("defer", reason);
			if (!issues.length) defer("no trusted open ticket");
			else if (issues.length > 1) defer("conflicting tickets");
			else if (!pilot) defer("pilot milestone missing");
			else if (!branchId) defer("branch ticket id unknown");
			else if (pilot.id !== id) defer("ticket id mismatch");
			else if (pilot.status !== "in-progress")
				defer("missing status:in-progress");
			else if (!interactive(pilot.body)) defer("interactive banner missing");
			else if (
				branchOf(pilot) !== branch ||
				(pilot.body.match(/^Branch:/gm)?.length ?? 0) !== 1
			)
				defer("branch declaration missing or mismatched");
			else if (!branches.includes(branch)) defer("origin branch missing");
			else if (
				heads.some((other) => other !== branch && recoveryId(other) === id)
			)
				defer("conflicting branches");
			else if (!pr) decide("hold", "supervised branch");
			else if (pulls.length > 1) defer("conflicting PRs");
			else if (!pr.author || !sameLogin(pr.author, pilot.author))
				defer("PR author unverified");
			else if (typeof pr.draft !== "boolean") defer("draft state unknown");
			else if (pr.draft) decide("hold", "supervised draft");
			else decide("review-only", "supervised handoff");
		}
	}
	return decisions;
}

export function pickTickets(input: PickInput): PickResult {
	const { tickets, doneIds, named, only, started } = input;
	const prs = input.prs.filter((pr) => pr.sameRepo && pr.base === "develop");
	const byId = new Map(tickets.map((t) => [t.id, t]));
	// The title stands in where the branch can't name the ticket (a claude/* one).
	const titleId = (pr: PullRequest) => pr.title.match(/^([TS]-\d+):/)?.[1];
	const prId = (pr: PullRequest) => ticketInBranch(pr.head) ?? titleId(pr);
	const isPrFor = (pr: PullRequest, t: TicketDoc) =>
		isFor(pr.head, t) || titleId(pr) === t.id;

	const merged = prs.filter((pr) => pr.mergedAt);
	const open = prs.filter((pr) => pr.state === "open");
	const recovery = recoveryDecisions(input, open);
	const cleared = new Set([
		...doneIds,
		...merged.flatMap((pr) => prId(pr) ?? []),
	]);
	const openFor = (t: TicketDoc) =>
		open.find(
			(pr) => isFor(pr.head, t) || new RegExp(`^${t.id}\\b`).test(pr.title),
		);
	const claimedBranch = (t: TicketDoc) =>
		input.branches.find((branch) => isFor(branch, t));

	const flight = (name: string, id: string | undefined, diff: string[]) => {
		const content = byId.get(id ?? "")?.content ?? "";
		return {
			name,
			id: id ?? name,
			files: [...diff, ...ticketFiles(content)],
			migration: diff.some(isMigrationPath) || isMigrationTicket(content),
		};
	};
	const reserved = new Set([
		...started,
		...recovery.flatMap((r) => r.claimants),
	]);
	const inFlight: InFlight[] = [
		...open.map((pr) =>
			flight(`PR #${pr.number}`, prId(pr), input.prFiles(pr.number)),
		),
		...Array.from(reserved, (id) => flight(id, id, [])),
		...recovery.flatMap(({ id, branch, pr }) =>
			pr === undefined ? flight(id, id, input.branchFiles(branch)) : [],
		),
		...tickets.flatMap((t) => {
			const branch = claimedBranch(t);
			return branch &&
				!openFor(t) &&
				!cleared.has(t.id) &&
				!recovery.some((r) => r.branch === branch)
				? flight(t.id, t.id, input.branchFiles(branch))
				: [];
		}),
	];

	const selfFiledCap = Math.floor(input.cap / 4);
	let selfFiled = started.filter((id) => {
		const t = byId.get(id);
		return t && isCleanup(t);
	}).length;

	const result: PickResult = {
		recovery,
		picks: [],
		skips: (input.skipped ?? []).filter(
			(s) => only.size === 0 || only.has(s.id),
		),
		unplanned: [],
		toClose: [],
		toRelease: [],
		securityUnknown: input.securityUnknown,
	};

	const whyNot = (t: TicketDoc): string | null => {
		if (t.skip) return t.skip;
		if (doneIds.has(t.id)) return "already in done/";
		const done = merged.find((pr) => isPrFor(pr, t));
		if (done) {
			const [list, todo] = t.private
				? [result.toRelease, "labelled awaiting-release"]
				: [result.toClose, "moved to done/"];
			list.push(`${t.id} (PR #${done.number})`);
			return `already merged (PR #${done.number}), still to be ${todo}`;
		}
		if (input.blockedIds.has(t.id)) return "has a blocked report";
		if (started.includes(t.id)) return "already started this shift";
		const pr = openFor(t);
		if (pr) return `open PR #${pr.number}: unfinished work`;
		const closed = prs.find((p) => p.state !== "open" && isPrFor(p, t));
		if (closed && !named.has(t.id)) {
			return `PR #${closed.number} was closed without merge; runs only when Alex names it`;
		}
		const branch = claimedBranch(t);
		if (branch && !closed) {
			return `branch ${branch} has no open PR: unfinished work`;
		}
		if (interactive(t.content)) {
			return "marked not eligible for unattended runs";
		}
		if (field(t.content, "Runner") === "devin") return "its runner is devin";
		const gate = parseGatedOn(t.content);
		if (gate) return `gated on ${gate}`;
		const unmet = [...new Set(t.blockedOn ?? parseBlockedOn(t.content))].filter(
			(id) => !cleared.has(id),
		);
		if (unmet.length > 0) return `blocked on ${unmet.join(", ")}`;
		if (priority(t) === null) {
			return "its priority can't be read: write it as `Priority: P0`, `P1` or `P2`";
		}
		if (priority(t) === "P0" && field(t.content, "Self-filed")) {
			return "self-filed: never P0";
		}
		let files: string[];
		try {
			files = ticketFiles(t.content);
		} catch (error) {
			return (error as Error).message;
		}
		if ((plan(t.content) === null) !== input.planMissing) {
			return input.planMissing ? "already planned" : NO_PLAN;
		}
		// With a private ticket on either side, even the kind of clash says too much.
		const held = (other: InFlight, why: string) =>
			t.private || isPrivateId(other.id) ? `waits on ${other.id}` : why;
		for (const other of inFlight) {
			const path = sharedFile(files, other.files);
			if (path) return held(other, `shares ${path} with ${other.name}`);
		}
		const migrating = inFlight.find((other) => other.migration);
		if (migrating && isMigrationTicket(t.content)) {
			return held(
				migrating,
				`has a migration, and ${migrating.name} already has one`,
			);
		}
		// The cleanup cap limits what a shift runs, not which plans Alex asks for.
		const asked = input.planMissing && named.has(t.id);
		if (isCleanup(t) && selfFiled >= selfFiledCap && !asked) {
			return `self-filed cleanup is capped at ${selfFiledCap} a shift`;
		}
		if (result.picks.length >= input.room) {
			return `over the ticket cap (room for ${input.room})`;
		}
		return null;
	};

	// Any P0, then the private tickets, then the rest by priority.
	const rank = (t: TicketDoc) => {
		const p = String(priority(t));
		return p === "P0" ? "0" : `${t.private ? 1 : 2}${p}`;
	};
	const candidates = tickets
		.filter((t) => only.size === 0 || only.has(t.id))
		.sort(
			(a, b) => rank(a).localeCompare(rank(b)) || number(a.id) - number(b.id),
		);
	for (const t of candidates) {
		const reason = whyNot(t);
		if (reason !== null) {
			if (reason === NO_PLAN && only.size === 0) result.unplanned.push(t.id);
			else result.skips.push({ id: t.id, reason });
			continue;
		}
		const files = ticketFiles(t.content);
		const planned = plan(t.content);
		result.picks.push({
			id: t.id,
			priority: priority(t) as string,
			model: (t.private ? t.model : field(t.content, "Model")) ?? "sonnet",
			title: t.content.match(/^# T-\d+ — (.*)$/m)?.[1] ?? "",
			files,
			plan: planned,
			check:
				planned && !t.private
					? planCheck(input.planAge(t.id), files)
					: undefined,
			private: t.private,
		});
		if (isCleanup(t)) selfFiled++;
		inFlight.push({
			name: t.id,
			id: t.id,
			files,
			migration: isMigrationTicket(t.content),
		});
	}
	return result;
}

function formatPick(p: Pick): string[] {
	const head = `pick  ${p.id}  ${p.priority}  ${p.model}`;
	if (p.private) {
		const has = p.plan ? "in the private issue" : "none yet";
		return [`${head}  plan: ${has}`];
	}
	return [
		`${head}  ${p.title}`,
		`      files: ${p.files.join(", ") || "none listed"}`,
		...(p.check ? [`      ${formatCheck(p.check)}`] : []),
		p.plan ? p.plan.replace(/^/gm, "      ") : "      plan: none yet",
	];
}

const formatCheck = (check: PlanAge) =>
	check === "unknown"
		? "plan: check first, its age is unknown"
		: `plan: check first, changed since ${check.since.slice(0, 8)}: ${check.changed.join(", ")}`;

function format(result: PickResult): string[] {
	const { picks, skips, unplanned, toClose, toRelease, securityUnknown } =
		result;
	return [
		...result.recovery.map(
			({ id, branch, pr, action, reason }) =>
				`recovery  ${id}  ${pr === undefined ? `branch ${branch}` : `PR #${pr}`}  ${action}  ${reason}`,
		),
		...(securityUnknown
			? [`security tickets: unknown: ${securityUnknown}`]
			: []),
		...picks.flatMap(formatPick),
		...(picks.length === 0 ? ["no ticket to pick"] : []),
		...skips.map((s) => `skip  ${s.id}  ${s.reason}`),
		...(unplanned.length > 0 ? [`${NO_PLAN}: ${unplanned.join(", ")}`] : []),
		...(toClose.length > 0 ? [`to move to done/: ${toClose.join(", ")}`] : []),
		...(toRelease.length > 0
			? [`to label awaiting-release: ${toRelease.join(", ")}`]
			: []),
	];
}

type Repo = Omit<
	PickInput,
	"room" | "cap" | "started" | "named" | "only" | "planMissing"
>;
type Found = Omit<
	Repo,
	"prs" | "branches" | "prFiles" | "branchFiles" | "planAge"
>;

const NOT_READY = "not labelled status:ready";

/** Why an open issue may not run, whatever else is true of it. */
function issueSkip(issue: IssueTicket): string | undefined {
	if (isGate(issue)) return "is a gate";
	switch (issue.status) {
		case "ready":
		// A blocked one gets its reason from `blockedIds`.
		case "blocked":
			return undefined;
		case "owner":
			return "only Alex can do it";
		case "parked":
			return "parked";
		case undefined:
			return "has no status: label (a fault)";
		default:
			return NOT_READY;
	}
}

/** P0 if either says so; else the label, the plan file, then P1. */
function issuePriority(
	label: string | undefined,
	planFile: string | null,
): string | null {
	const planned = planFile === null ? "P1" : ticketPriority(planFile);
	const labelled = label?.toUpperCase();
	if (planned === null || (labelled && !/^P[0-2]$/.test(labelled))) return null;
	return planned === "P0" ? planned : (labelled ?? planned);
}

interface PrivateTickets {
	tickets: TicketDoc[];
	doneIds: string[];
	blockedIds: string[];
}

/** A private ticket, plan and all, is its issue: nothing of it is committed. */
function privateTicket(
	repoRoot: string,
	issue: IssueTicket,
	ticketAuthor: string,
): TicketDoc {
	const header = `# ${issue.id} — `;
	let content = `${header}\n${issue.body.replace(/\r\n/g, "\n")}`;
	// A private ticket's status is its own: only whether it may run is printed.
	let skip = issueSkip(issue) && (isGate(issue) ? "is a gate" : NOT_READY);
	try {
		ticketFiles(content);
	} catch {
		// The parser's message quotes the plan.
		content = header;
		skip ??= "its plan can't be read";
	}
	return {
		id: issue.id,
		dir: "queue",
		content,
		priority: issuePriority(issue.priority, null),
		blockedOn:
			!skip && issue.status === "ready"
				? listBlockers(repoRoot, issue.issueNumber, ticketAuthor, SECURITY_REPO)
				: [],
		skip,
		private: true,
		model: issue.model,
	};
}

function securityTickets(
	repoRoot: string,
	ticketAuthor: string,
): PrivateTickets {
	const own = listOwnIssues(repoRoot, ticketAuthor, SECURITY_REPO);
	const finished = (issue: IssueTicket) =>
		issue.state === "closed" || Boolean(issue.awaitingRelease);
	const open = own.filter((issue) => !finished(issue));
	return {
		tickets: open.map((issue) => privateTicket(repoRoot, issue, ticketAuthor)),
		doneIds: own.filter(finished).map((issue) => issue.id),
		blockedIds: open
			.filter((issue) => issue.status === "blocked")
			.map((issue) => issue.id),
	};
}

/** This repo's tickets still pick when the private ones can't be read. */
function withSecurityTickets(
	repoRoot: string,
	ticketAuthor: string,
	found: Found,
): Found {
	try {
		const secret = securityTickets(repoRoot, ticketAuthor);
		return {
			...found,
			tickets: [...found.tickets, ...secret.tickets],
			doneIds: new Set([...found.doneIds, ...secret.doneIds]),
			blockedIds: new Set([...found.blockedIds, ...secret.blockedIds]),
		};
	} catch (error) {
		return { ...found, securityUnknown: failureReason(error) };
	}
}

/** The ticket fields of `Repo`, from issues and their committed plans. */
function issueTickets(
	repoRoot: string,
	ref: string,
	ticketAuthor: string,
): Found {
	const issues = listIssueTickets(repoRoot, ticketAuthor);
	const byAuthor = (issue: IssueTicket) =>
		sameLogin(issue.author, ticketAuthor);
	// Anyone can open an issue: only the ticket author's become tickets.
	const own = issues.filter(byAuthor);
	const open = own
		.filter((issue) => issue.state === "open")
		.map((issue) => ({
			...issue,
			body: issue.body.replace(/\r\n/g, "\n").split(/^## Plan\b/m)[0] ?? "",
		}));
	const ids = (list: IssueTicket[]) => new Set(list.map((issue) => issue.id));

	const toTicket = (issue: IssueTicket): TicketDoc => {
		const { id } = issue;
		const skip = issueSkip(issue);
		const title = oneLine(bareTitle(issue.title));
		const header = [
			`# ${id} — ${title}`,
			...(issue.model ? [`Model: ${issue.model}`] : []),
		];
		const head = issue.body;
		// An open fence would hide the plan file's section that follows.
		const openFence = (head.match(/^\s*```/gm)?.length ?? 0) % 2 === 1;
		const planFile = readFileAtRef(repoRoot, ref, planPath(id));
		const candidate = !skip && issue.status === "ready";
		return {
			id,
			dir: "queue",
			content: [
				...header,
				head,
				...(openFence ? ["```"] : []),
				(planFile && plan(planFile)) ?? "",
			].join("\n"),
			priority: issuePriority(issue.priority, planFile),
			blockedOn: candidate
				? listBlockers(repoRoot, issue.issueNumber, ticketAuthor)
				: [],
			skip,
		};
	};

	return {
		openIssues: open,
		tickets: open.map(toTicket),
		skipped: issues
			.filter((issue) => issue.state === "open" && !byAuthor(issue))
			.map((issue) => ({
				id: issue.id,
				reason: `opened by ${issue.author}, not the ticket author`,
			})),
		doneIds: ids(own.filter((issue) => issue.state === "closed")),
		blockedIds: ids(open.filter((issue) => issue.status === "blocked")),
	};
}

const CHECKED_RE = /^Checked:\s*([0-9a-f]{7,40})\b/m;

/**
 * Reads the files changed at `ref` since a plan was written or last checked.
 * A shallow clone dates a file to the oldest commit it has, so it is deepened
 * first; anything that can't be read is "unknown", never "unchanged".
 */
function planAges(repoRoot: string, ref: string): PickInput["planAge"] {
	const git = commandLines(repoRoot);
	const isShallow = () =>
		git("git", ["rev-parse", "--is-shallow-repository"])[0] === "true";
	let whole: boolean | undefined;
	const hasHistory = () => {
		if (whole === undefined) {
			try {
				if (isShallow()) git("git", ["fetch", "-q", "--unshallow", "origin"]);
				whole = !isShallow();
			} catch {
				whole = false;
			}
		}
		return whole;
	};
	const inHistory = (commit: string) => {
		try {
			git("git", ["merge-base", "--is-ancestor", commit, ref]);
			return true;
		} catch {
			return false;
		}
	};

	return (id) => {
		if (!hasHistory()) return "unknown";
		try {
			const path = planPath(id);
			const header = readFileAtRef(repoRoot, ref, path)?.split(
				/^## Plan\b/m,
			)[0];
			const checked = header?.match(CHECKED_RE)?.[1];
			const since =
				checked && inHistory(checked)
					? checked
					: git("git", ["log", "-1", "--format=%H", ref, "--", path])[0];
			if (!since) return "unknown";
			// Without renames, so a listed file that moved shows under its old name.
			const changed = git("git", [
				...["-c", "core.quotePath=false", "diff", "--name-only"],
				...["--no-renames", since, ref, "--"],
			]);
			return { since, changed };
		} catch {
			return "unknown";
		}
	};
}

export function realDeps(repoRoot: string): (ref: string) => Repo {
	const run = commandLines(repoRoot);

	const fileTickets = (ref: string) => {
		// ls-tree prints nothing, successfully, for a directory a bad ref lacks.
		run("git", ["rev-parse", "--verify", `${ref}^{commit}`]);
		const names = (dir: string) =>
			run("git", ["ls-tree", "--name-only", ref, `Docs/tickets/${dir}/`])
				.map((path) => ({ path, id: path.match(/\/(T-\d+)-[^/]*\.md$/)?.[1] }))
				.filter((f): f is { path: string; id: string } => Boolean(f.id));
		return {
			tickets: TICKET_DIRS.flatMap((dir) =>
				names(dir).map(({ path, id }) => ({
					id,
					dir,
					content: readFileAtRef(repoRoot, ref, path) ?? "",
				})),
			),
			doneIds: new Set(names("done").map((f) => f.id)),
			blockedIds: new Set(names("blocked").map((f) => f.id)),
		};
	};

	return (ref) => {
		const { ticketSource, ticketAuthor } = ticketConfigAt(repoRoot, ref);
		return {
			// A plan in a ticket file has no age of its own.
			planAge: ticketSource === "issues" ? planAges(repoRoot, ref) : () => null,
			...(ticketSource === "issues"
				? withSecurityTickets(
						repoRoot,
						ticketAuthor,
						issueTickets(repoRoot, ref, ticketAuthor),
					)
				: fileTickets(ref)),
			prs: listPulls(repoRoot),
			branches: run("git", ["ls-remote", "--heads", "origin"]).map((line) =>
				line.replace(/^.*refs\/heads\//, ""),
			),
			prFiles: (n) =>
				ghList<string>(
					repoRoot,
					`repos/{owner}/{repo}/pulls/${n}/files?per_page=100`,
					".[].filename | @json",
				),
			branchFiles: (branch) => {
				run("git", ["fetch", "-q", "origin", branch]);
				return run("git", [
					"diff",
					"--name-only",
					"origin/develop...FETCH_HEAD",
				]);
			},
		};
	};
}

function parseArgs(argv: string[]) {
	const options = {
		ref: "origin/develop",
		room: Number.NaN,
		cap: Number.NaN,
		started: [] as string[],
		named: new Set<string>(),
		only: new Set<string>(),
		planMissing: false,
	};
	for (let i = 0; i < argv.length; i += 2) {
		const [flag, value] = [argv[i], argv[i + 1]];
		if (value === undefined) throw new Error(`${flag} needs a value`);
		if (flag === "--ref") options.ref = value;
		else if (flag === "--room") options.room = Number(value);
		else if (flag === "--cap") options.cap = Number(value);
		else if (flag === "--started")
			options.started = value.split(",").filter(Boolean);
		else if (flag === "--named") options.named.add(value);
		else if (flag === "--plan" && value === "missing")
			options.planMissing = true;
		else if (flag === "--only") {
			options.only.add(value);
			options.named.add(value);
		} else throw new Error(`unknown option ${flag}`);
	}
	if (!Number.isInteger(options.room) || !Number.isInteger(options.cap)) {
		throw new Error("--room and --cap must be whole numbers");
	}
	return options;
}

/** Returns the exit code. A source that can't be read picks nothing. */
export function runPickTickets(
	argv: string[],
	read: (ref: string) => Repo,
	print: (line: string) => void = console.log,
): number {
	try {
		const { ref, ...options } = parseArgs(argv);
		for (const line of format(pickTickets({ ...read(ref), ...options }))) {
			print(line);
		}
		return 0;
	} catch (error) {
		print(`PICK_FAILED: ${(error as Error).message}`);
		return 1;
	}
}

if (isEntryPoint(import.meta.url)) {
	process.exitCode = runPickTickets(
		process.argv.slice(2),
		realDeps(resolveRepoRoot()),
	);
}
