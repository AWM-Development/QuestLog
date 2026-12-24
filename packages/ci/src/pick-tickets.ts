// Which tickets a night shift may start, and why it leaves out the rest
// (Docs/AUTOPILOT_MANDATE.md §§ 4 and 9). Run by `scripts/start-shift.sh`.
// It reads tickets from a git ref and state from GitHub; it writes nothing.

import { execFileSync } from "node:child_process";
import { parseBlockedOn, parseGatedOn } from "./gate-guard.js";
import {
	isEntryPoint,
	readFileAtRef,
	resolveRepoRoot,
	ticketPriority,
} from "./guard-utils.js";
import { inScope, parseFilesInScope } from "./plan-scope.js";
import { parseContextFiles } from "./scope-guard.js";

const TICKET_DIRS = ["in-progress", "queue", "backlog"] as const;
const TICKET_BRANCH_RE = /^(?:feat|chore|fix|refactor)\/[^/]+\/t-(\d+)-/;
// Read by a ticket, not changed by it. Only used before the plan exists.
const REFERENCE_RE =
	/^(\.claude\/rules\/|Docs\/(mockups|milestones|tickets\/(queue|backlog|in-progress|done|gated|reports|archive))\/|Docs\/(AUTOPILOT_MANDATE|PATTERNS|DEVELOPMENT_GUIDE|DESIGN_SYSTEM|PRD|ARCHITECTURE))/;
const MIGRATION_PATH_RE = /(^|\/)(migrations|db\/schema)(\/|\.ts$)/;

export interface TicketDoc {
	id: string;
	dir: (typeof TICKET_DIRS)[number];
	content: string;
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

export interface PickInput {
	tickets: TicketDoc[];
	doneIds: Set<string>;
	blockedIds: Set<string>;
	prs: PullRequest[];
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
}

export interface Pick {
	id: string;
	priority: string;
	model: string;
	title: string;
	files: string[];
	plan: string | null;
}

export interface PickResult {
	picks: Pick[];
	skips: { id: string; reason: string }[];
	/** Merged tickets the bookkeeping PR still has to move to done/. */
	toClose: string[];
}

const field = (content: string, name: string) =>
	content.match(new RegExp(`^${name}:\\s*([\\w-]+)`, "m"))?.[1];
const priority = ({ content }: TicketDoc) => ticketPriority(content);
const isCleanup = (ticket: TicketDoc) =>
	field(ticket.content, "Self-filed") === "cleanup";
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
	return (
		(unsure(a, b) || unsure(b, a)) && (x.startsWith(y) || y.startsWith(x))
	);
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
	files: string[];
	migration: boolean;
}

export function pickTickets(input: PickInput): PickResult {
	const { tickets, doneIds, named, only, started } = input;
	const prs = input.prs.filter((pr) => pr.sameRepo && pr.base === "develop");
	const byId = new Map(tickets.map((t) => [t.id, t]));
	const headId = (branch: string) => {
		const id = branch.match(TICKET_BRANCH_RE)?.[1];
		return id === undefined ? undefined : `T-${id}`;
	};
	const branchOf = (t: TicketDoc) => t.content.match(/^Branch:\s*(\S+)/m)?.[1];
	const isFor = (branch: string, t: TicketDoc) =>
		headId(branch) === t.id || branch === branchOf(t);
	// The title stands in where the branch can't name the ticket (a claude/* one).
	const titleId = (pr: PullRequest) => pr.title.match(/^(T-\d+):/)?.[1];
	const prId = (pr: PullRequest) => headId(pr.head) ?? titleId(pr);
	const isPrFor = (pr: PullRequest, t: TicketDoc) =>
		isFor(pr.head, t) || titleId(pr) === t.id;

	const merged = prs.filter((pr) => pr.mergedAt);
	const open = prs.filter((pr) => pr.state === "open");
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
			files: [...diff, ...ticketFiles(content)],
			migration: diff.some(isMigrationPath) || isMigrationTicket(content),
		};
	};
	const inFlight: InFlight[] = [
		...open.map((pr) =>
			flight(`PR #${pr.number}`, prId(pr), input.prFiles(pr.number)),
		),
		...started.map((id) => flight(id, id, [])),
		...tickets.flatMap((t) => {
			const branch = claimedBranch(t);
			return branch && !openFor(t) && !cleared.has(t.id)
				? flight(t.id, t.id, input.branchFiles(branch))
				: [];
		}),
	];

	const selfFiledCap = Math.floor(input.cap / 4);
	let selfFiled = started.filter((id) => {
		const t = byId.get(id);
		return t && isCleanup(t);
	}).length;

	const result: PickResult = { picks: [], skips: [], toClose: [] };

	const whyNot = (t: TicketDoc): string | null => {
		if (doneIds.has(t.id)) return "already in done/";
		const done = merged.find((pr) => isPrFor(pr, t));
		if (done) {
			result.toClose.push(`${t.id} (PR #${done.number})`);
			return `already merged (PR #${done.number}), still to be moved to done/`;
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
		if (t.content.includes("NOT ELIGIBLE FOR AUTONOMOUS")) {
			return "marked not eligible for unattended runs";
		}
		if (field(t.content, "Runner") === "devin") return "its runner is devin";
		const gate = parseGatedOn(t.content);
		if (gate) return `gated on ${gate}`;
		const unmet = [...new Set(parseBlockedOn(t.content))].filter(
			(id) => !cleared.has(id),
		);
		if (unmet.length > 0) return `blocked on ${unmet.join(", ")}`;
		if (priority(t) === null) {
			return "its priority can't be read: write it as `Priority: P0`, `P1` or `P2`";
		}
		if (priority(t) === "P0") {
			if (field(t.content, "Self-filed")) return "self-filed: never P0";
			if (!named.has(t.id)) return "P0: runs only when Alex names it";
		}
		let files: string[];
		try {
			files = ticketFiles(t.content);
		} catch (error) {
			return (error as Error).message;
		}
		for (const other of inFlight) {
			const path = sharedFile(files, other.files);
			if (path) return `shares ${path} with ${other.name}`;
		}
		const migrating = inFlight.find((other) => other.migration);
		if (migrating && isMigrationTicket(t.content)) {
			return `has a migration, and ${migrating.name} already has one`;
		}
		if (isCleanup(t) && selfFiled >= selfFiledCap) {
			return `self-filed cleanup is capped at ${selfFiledCap} a shift`;
		}
		if (result.picks.length >= input.room) {
			return `over the ticket cap (room for ${input.room})`;
		}
		return null;
	};

	const candidates = tickets
		.filter((t) => only.size === 0 || only.has(t.id))
		.sort(
			(a, b) =>
				String(priority(a)).localeCompare(String(priority(b))) ||
				number(a.id) - number(b.id),
		);
	for (const t of candidates) {
		const reason = whyNot(t);
		if (reason !== null) {
			result.skips.push({ id: t.id, reason });
			continue;
		}
		const files = ticketFiles(t.content);
		result.picks.push({
			id: t.id,
			priority: priority(t) as string,
			model: field(t.content, "Model") ?? "sonnet",
			title: t.content.match(/^# T-\d+ — (.*)$/m)?.[1] ?? "",
			files,
			plan: plan(t.content),
		});
		if (isCleanup(t)) selfFiled++;
		inFlight.push({
			name: t.id,
			files,
			migration: isMigrationTicket(t.content),
		});
	}
	return result;
}

function format({ picks, skips, toClose }: PickResult): string[] {
	return [
		...picks.flatMap((p) => [
			`pick  ${p.id}  ${p.priority}  ${p.model}  ${p.title}`,
			`      files: ${p.files.join(", ") || "none listed"}`,
			p.plan
				? p.plan.replace(/^/gm, "      ")
				: "      plan: none yet, write it before launching",
		]),
		...(picks.length === 0 ? ["no ticket to pick"] : []),
		...skips.map((s) => `skip  ${s.id}  ${s.reason}`),
		...(toClose.length > 0 ? [`to move to done/: ${toClose.join(", ")}`] : []),
	];
}

type Repo = Omit<PickInput, "room" | "cap" | "started" | "named" | "only">;

export function realDeps(repoRoot: string): (ref: string) => Repo {
	const run = (command: string, args: string[]) =>
		execFileSync(command, args, {
			cwd: repoRoot,
			encoding: "utf-8",
			stdio: ["ignore", "pipe", "pipe"],
			maxBuffer: 64 * 1024 * 1024,
		})
			.split("\n")
			.filter((line) => line !== "");
	const gh = (path: string, jq: string) =>
		run("gh", ["api", "--paginate", path, "--jq", jq]);

	return (ref) => {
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
			prs: gh(
				"repos/{owner}/{repo}/pulls?state=all&per_page=100",
				".[] | {number,title,head:.head.ref,base:.base.ref,state,mergedAt:.merged_at,sameRepo:(.head.repo.full_name == .base.repo.full_name)}",
			).map((line) => JSON.parse(line) as PullRequest),
			branches: run("git", ["ls-remote", "--heads", "origin"]).map((line) =>
				line.replace(/^.*refs\/heads\//, ""),
			),
			prFiles: (n) =>
				gh(
					`repos/{owner}/{repo}/pulls/${n}/files?per_page=100`,
					".[].filename",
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
