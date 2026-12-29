import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SECURITY_REPO } from "./issues.js";
import {
	type PickInput,
	type TicketDoc,
	pickTickets,
	realDeps,
	runPickTickets,
} from "./pick-tickets.js";
import type { PullRequest } from "./pulls.js";

interface TicketOptions {
	dir?: TicketDoc["dir"];
	priority?: string;
	files?: string[];
	extra?: string;
	scope?: string;
}

function ticket(
	n: number,
	{
		dir = "queue",
		priority = "P1",
		files = [`src/f${n}.ts`],
		extra = "",
		scope = "do it",
	}: TicketOptions = {},
): TicketDoc {
	return {
		id: `T-${n}`,
		dir,
		content: `# T-${n} — title ${n}

Priority: ${priority}
${extra}
Branch: feat/m-x/t-${n}-slug

Context files (load ONLY these):
${files.map((f) => `  - ${f}`).join("\n")}

Model: sonnet

Scope: ${scope}
`,
	};
}

const plan = (...files: string[]) =>
	`\n## Plan\n\n**Goal:** g\n\n**Files in scope:**\n${files.map((f) => `  - ${f}`).join("\n")}\n\n**Risk:** routine\n`;

const pr = (
	number: number,
	head: string,
	overrides: Partial<PullRequest> = {},
): PullRequest => ({
	number,
	title: "x",
	head,
	base: "develop",
	state: "open",
	mergedAt: null,
	sameRepo: true,
	...overrides,
});

const pick = (tickets: TicketDoc[], overrides: Partial<PickInput> = {}) =>
	pickTickets({
		tickets,
		doneIds: new Set(),
		blockedIds: new Set(),
		prs: [],
		branches: [],
		prFiles: () => [],
		branchFiles: () => [],
		room: 10,
		cap: 10,
		started: [],
		named: new Set(),
		only: new Set(),
		...overrides,
	});

const picked = (result: ReturnType<typeof pickTickets>) =>
	result.picks.map((p) => p.id);
const reason = (result: ReturnType<typeof pickTickets>, id: string) =>
	result.skips.find((s) => s.id === id)?.reason ?? "";

describe("order", () => {
	it("is priority, then number, with a missing priority as P1", () => {
		const unlabelled = ticket(5);
		unlabelled.content = unlabelled.content.replace("Priority: P1\n", "");
		const result = pick([
			ticket(30, { priority: "P2" }),
			ticket(20),
			unlabelled,
			ticket(100),
		]);
		expect(picked(result)).toEqual(["T-5", "T-20", "T-100", "T-30"]);
	});
});

describe("private tickets", () => {
	const secret = (n: number, priority = "P1"): TicketDoc => ({
		...ticket(n, { priority }),
		id: `S-${n}`,
		priority,
		private: true,
	});

	it("come after any P0 and before this repo's P1s", () => {
		const result = pick([
			ticket(1),
			secret(901, "P2"),
			secret(900),
			ticket(2, { priority: "P0" }),
		]);
		expect(picked(result)).toEqual(["T-2", "S-900", "S-901", "T-1"]);
	});

	const migration = "packages/core/src/db/migrations/0001.sql";
	const other = "packages/core/src/db/migrations/0002.sql";
	const secretOn = (file: string): TicketDoc => ({
		...secret(900),
		content: secret(900).content.replace("src/f900.ts", file),
	});

	it.each([
		["file", "src/hidden.ts", "src/hidden.ts"],
		["migration", migration, other],
	])("give only what is waited on for a shared %s", (_, secretFile, file) => {
		const open = ticket(1, { files: [file] });
		const behind = pick([open, secretOn(secretFile)]);
		expect(reason(behind, "T-1")).toBe("waits on S-900");

		const ahead = pick([secretOn(secretFile), open], {
			started: ["T-1"],
		});
		expect(reason(ahead, "S-900")).toBe("waits on T-1");
	});

	it("waits on a PR by its number when no ticket names it", () => {
		const result = pick([secretOn("src/hidden.ts")], {
			prs: [pr(4, "chore/other")],
			prFiles: () => ["src/hidden.ts"],
		});
		expect(reason(result, "S-900")).toBe("waits on PR #4");
	});

	it("take their branch from their id, not from their text", () => {
		const named = secret(900);
		named.content = named.content.replace(/^Branch:.*$/m, "Branch: develop");
		const result = pick([named], { branches: ["develop"] });
		expect(picked(result)).toEqual(["S-900"]);
	});

	it("is found by a PR that only its title names", () => {
		const result = pick([secret(900)], {
			prs: [
				pr(4, "claude/abc", {
					title: "S-900: placeholder",
					state: "closed",
					mergedAt: "2026",
				}),
			],
		});
		expect(picked(result)).toEqual([]);
		expect(result.toRelease).toEqual(["S-900 (PR #4)"]);
		expect(result.toClose).toEqual([]);
	});
});

describe("eligibility", () => {
	it.each([
		["Gated on: G-004 — decide first", "gated on G-004"],
		["Blocked on: T-1, T-2 — merged first (T-2 adds it)", "blocked on T-2"],
		[
			"**⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.** Alex runs it.",
			"not eligible",
		],
		["Runner: devin", "devin"],
	])("skips a ticket with %s", (extra, why) => {
		const result = pick([ticket(9, { dir: "backlog", extra })], {
			doneIds: new Set(["T-1"]),
		});
		expect(picked(result)).toEqual([]);
		expect(reason(result, "T-9")).toContain(why);
		expect(reason(result, "T-9")).not.toContain("T-2, T-2");
	});

	it("counts a merged PR as clearing a blocker not yet moved to done/", () => {
		const result = pick(
			[ticket(9, { dir: "backlog", extra: "Blocked on: T-2" })],
			{
				prs: [
					pr(4, "feat/m-x/t-2-slug", { state: "closed", mergedAt: "2026" }),
				],
			},
		);
		expect(picked(result)).toEqual(["T-9"]);
	});

	it("skips a ticket with a blocked report or already in done/", () => {
		const result = pick([ticket(1), ticket(2)], {
			blockedIds: new Set(["T-1"]),
			doneIds: new Set(["T-2"]),
		});
		expect(picked(result)).toEqual([]);
		expect(reason(result, "T-1")).toContain("blocked report");
		expect(reason(result, "T-2")).toContain("done");
	});

	it("skips a merged ticket still in queue/ and lists it for the move", () => {
		const result = pick([ticket(2)], {
			prs: [pr(4, "chore/m-x/t-2-slug", { state: "closed", mergedAt: "2026" })],
		});
		expect(reason(result, "T-2")).toContain("merged (PR #4)");
		expect(result.toClose).toEqual(["T-2 (PR #4)"]);
	});

	it("ignores a PR from a fork, or one that only mentions the ticket", () => {
		const result = pick([ticket(2)], {
			prs: [
				pr(4, "feat/m-x/t-2-slug", { sameRepo: false }),
				pr(5, "tickets/m-x", {
					title: "file T-2 and T-3",
					state: "closed",
					mergedAt: "2026",
				}),
			],
		});
		expect(picked(result)).toEqual(["T-2"]);
	});
});

describe("a merged PR known only by its title", () => {
	const merged = pr(9, "claude/abc", {
		title: "T-1: thing",
		state: "closed",
		mergedAt: "2026-12-24T00:00:00Z",
	});

	it("counts as merged, for itself and what it blocks", () => {
		const result = pick(
			[
				ticket(1),
				ticket(2, { dir: "backlog", extra: "Blocked on: T-1 — merged first" }),
			],
			{ prs: [merged] },
		);
		expect(picked(result)).toEqual(["T-2"]);
		expect(result.toClose).toEqual(["T-1 (PR #9)"]);
	});
});

describe("priority spellings", () => {
	it.each([
		"**Priority:** P0",
		"**Priority**: P0",
		"Priority: p0",
		"- priority: **P0**",
		"Priority: P0   # urgent",
	])("reads %s as P0", (line) => {
		const t = ticket(1);
		t.content = t.content.replace("Priority: P1", line);
		expect(pick([t]).picks[0]?.priority).toBe("P0");
	});

	it.each([
		"Priority: high",
		"Priority: P0/P1",
		"Priority - P0",
		"## Priority\n\nP0",
		"Priority: P1\nPriority: P0",
		"| Priority | P0 |",
	])("refuses to pick on %j", (line) => {
		const t = ticket(1);
		t.content = t.content.replace("Priority: P1", line);
		const result = pick([t], { named: new Set(["T-1"]) });
		expect(picked(result)).toEqual([]);
		expect(reason(result, "T-1")).toContain("priority");
	});
});

describe("a plan that can't be read", () => {
	it("skips that ticket and picks the rest", () => {
		const bad = ticket(1);
		bad.content += "\n## Plan\n\n**Files in scope:**\n  - a.ts, b.ts\n";
		const result = pick([bad, ticket(2)]);
		expect(picked(result)).toEqual(["T-2"]);
		expect(reason(result, "T-1")).toContain("can't read");
	});
});

describe("overlapping globs", () => {
	it.each([
		["src/a/*.ts", "src/a/x*"],
		["src/**/*.ts", "src/a/*.tsx"],
		["src/**/x.ts", "src/a/"],
		["src/{a,b}.ts", "src/b*"],
	])("treats %s and %s as overlapping", (one, other) => {
		const result = pick([
			ticket(1, { extra: "", files: [one] }),
			ticket(2, { files: [other] }),
		]);
		expect(picked(result)).toEqual(["T-1"]);
	});

	it("keeps globs apart when their folders are", () => {
		const result = pick([
			ticket(1, { files: ["src/a/*.ts"] }),
			ticket(2, { files: ["src/b/*.ts"] }),
		]);
		expect(picked(result)).toEqual(["T-1", "T-2"]);
	});
});

describe("unfinished work", () => {
	it.each([
		["an open PR", { prs: [pr(4, "feat/m-x/t-2-slug")] }, "open PR #4"],
		[
			"an open PR on another branch titled for it",
			{ prs: [pr(4, "claude/abc", { title: "T-2: thing" })] },
			"open PR #4",
		],
		[
			"a branch with no PR",
			{ branches: ["feat/m-x/t-2-slug"] },
			"branch feat/m-x/t-2-slug has no open PR",
		],
	])("is left to step 2: %s", (_, overrides, why) => {
		const result = pick([ticket(2)], overrides);
		expect(picked(result)).toEqual([]);
		expect(reason(result, "T-2")).toContain(why);
	});

	it("retries a PR closed unmerged only when Alex names it", () => {
		const prs = [pr(4, "feat/m-x/t-2-slug", { state: "closed" })];
		expect(reason(pick([ticket(2)], { prs }), "T-2")).toContain(
			"closed without merge",
		);
		expect(picked(pick([ticket(2)], { prs, named: new Set(["T-2"]) }))).toEqual(
			["T-2"],
		);
	});
});

describe("shared files", () => {
	it("skips a ticket sharing a file with an open PR's diff", () => {
		const result = pick([ticket(1, { files: ["src/a.ts"] }), ticket(2)], {
			prs: [pr(7, "chore/role-skills")],
			prFiles: () => ["src/a.ts"],
		});
		expect(picked(result)).toEqual(["T-2"]);
		expect(reason(result, "T-1")).toBe("shares src/a.ts with PR #7");
	});

	it("skips a ticket sharing a file with an earlier pick", () => {
		const result = pick([
			ticket(1, { files: ["src/a.ts"] }),
			ticket(2, { files: ["src/a.ts", "src/b.ts"] }),
			ticket(3, { files: ["src/b.ts"] }),
		]);
		expect(picked(result)).toEqual(["T-1", "T-3"]);
		expect(reason(result, "T-2")).toBe("shares src/a.ts with T-1");
	});

	it("counts what a claimed branch changed, directories included", () => {
		const result = pick(
			[ticket(1), ticket(2, { files: ["src/c/"] }), ticket(3)],
			{
				branches: ["feat/m-x/t-1-slug"],
				branchFiles: () => ["src/c/d.ts"],
			},
		);
		expect(picked(result)).toEqual(["T-3"]);
		expect(reason(result, "T-2")).toBe("shares src/c/ with T-1");
	});

	it("treats a ticket already started this shift as in flight", () => {
		const result = pick(
			[ticket(1, { files: ["src/a.ts"] }), ticket(2, { files: ["src/a.ts"] })],
			{ started: ["T-1"] },
		);
		expect(picked(result)).toEqual([]);
		expect(reason(result, "T-1")).toContain("already started");
		expect(reason(result, "T-2")).toBe("shares src/a.ts with T-1");
	});

	it("uses the plan's files, not the reading list, once there is a plan", () => {
		const one = ticket(1, { files: ["src/read.ts"] });
		one.content += plan("`src/a.ts` (new)");
		const two = ticket(2, { files: ["src/read.ts"] });
		two.content += plan("src/b.ts");
		const result = pick([one, two]);
		expect(picked(result)).toEqual(["T-1", "T-2"]);
		expect(result.picks[0]?.files).toEqual(["src/a.ts"]);
	});

	it("matches a plan's globs, and counts one over the schema as a migration", () => {
		const one = ticket(1);
		one.content += plan("packages/core/src/db/**");
		const two = ticket(2);
		two.content += plan("packages/core/src/db/test-helpers.ts");
		const three = ticket(3, {
			files: ["packages/observability/src/db/schema.ts"],
		});
		const result = pick([one, two, three]);
		expect(reason(result, "T-2")).toContain("with T-1");
		expect(reason(result, "T-3")).toContain("migration");
	});

	it("without a plan, ignores reference-only documents", () => {
		const files = [
			"Docs/AUTOPILOT_MANDATE.md § 4",
			"Docs/mockups/x/index.html",
		];
		expect(picked(pick([ticket(1, { files }), ticket(2, { files })]))).toEqual([
			"T-1",
			"T-2",
		]);
	});
});

describe("migrations", () => {
	const schema = "packages/core/src/db/schema/tables.ts";
	const sql = "packages/core/src/db/migrations/0009_x.sql";

	it("allows one at a time, judged by the files", () => {
		const result = pick([
			ticket(1, { files: [schema] }),
			ticket(2, { files: ["packages/observability/src/db/schema.ts"] }),
			ticket(3, { scope: "migration of the notes into topic files" }),
		]);
		expect(picked(result)).toEqual(["T-1", "T-3"]);
		expect(reason(result, "T-2")).toContain("migration");
	});

	it("counts one in flight", () => {
		const result = pick([ticket(2, { files: [schema] })], {
			prs: [pr(7, "feat/m-x/t-99-slug")],
			prFiles: () => [sql],
		});
		expect(reason(result, "T-2")).toContain("migration");
	});
});

describe("P0 and self-filed", () => {
	it("runs a P0 without Alex naming it, ahead of a lower number", () => {
		const tickets = [ticket(1), ticket(2, { priority: "P0" })];
		expect(picked(pick(tickets))).toEqual(["T-2", "T-1"]);
	});

	it("never runs a self-filed P0", () => {
		const tickets = [ticket(1, { priority: "P0", extra: "Self-filed: bug" })];
		expect(reason(pick(tickets, { named: new Set(["T-1"]) }), "T-1")).toContain(
			"never P0",
		);
	});

	it("takes one self-filed cleanup in four, counting those already started", () => {
		const cleanup = { extra: "Self-filed: cleanup" };
		const tickets = [
			ticket(1, cleanup),
			ticket(2, cleanup),
			ticket(3, { extra: "Self-filed: bug" }),
		];
		expect(picked(pick(tickets, { cap: 4 }))).toEqual(["T-1", "T-3"]);
		expect(picked(pick(tickets, { cap: 8 }))).toEqual(["T-1", "T-2", "T-3"]);
		expect(picked(pick(tickets, { cap: 4, started: ["T-1"] }))).toEqual([
			"T-3",
		]);
	});
});

describe("cap and only", () => {
	it("stops at the room left", () => {
		const result = pick([ticket(1), ticket(2)], { room: 1 });
		expect(picked(result)).toEqual(["T-1"]);
		expect(reason(result, "T-2")).toContain("cap");
	});

	it("looks only at the named ticket with --only", () => {
		const result = pick([ticket(1), ticket(2, { priority: "P0" })], {
			only: new Set(["T-2"]),
			named: new Set(["T-2"]),
		});
		expect(picked(result)).toEqual(["T-2"]);
		expect(result.skips).toEqual([]);
	});
});

describe("the CLI", () => {
	let root: string | null = null;
	const path = process.env.PATH;
	afterEach(() => {
		process.env.PATH = path;
		if (root) rmSync(root, { recursive: true, force: true });
		root = null;
	});

	const git = (cwd: string, ...args: string[]) => {
		const result = spawnSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ cwd, encoding: "utf-8" },
		);
		expect(result.status, result.stderr).toBe(0);
	};

	/** An origin with two queued tickets, a clone of it, and a `gh` that lists one open PR. */
	function repo(ghScript: string) {
		root = mkdtempSync(join(tmpdir(), "pick-"));
		const origin = join(root, "origin");
		const clone = join(root, "clone");
		mkdirSync(join(origin, "Docs/tickets/queue"), { recursive: true });
		mkdirSync(join(origin, "Docs/tickets/done"), { recursive: true });
		for (const n of [1, 2]) {
			writeFileSync(
				join(origin, `Docs/tickets/queue/T-${n}-slug.md`),
				ticket(n).content,
			);
		}
		writeFileSync(join(origin, "Docs/tickets/done/.gitkeep"), "");
		git(origin, "init", "-q", "-b", "develop");
		git(origin, "add", "-A");
		git(origin, "commit", "-qm", "init");
		git(origin, "branch", "feat/m-x/t-2-slug");
		git(root, "clone", "-q", origin, clone);
		const bin = join(root, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "gh"), `#!/bin/sh\n${ghScript}\n`);
		chmodSync(join(bin, "gh"), 0o755);
		process.env.PATH = `${bin}:${path}`;
		return clone;
	}

	const run = (cwd: string, args: string[]) => {
		const lines: string[] = [];
		const code = runPickTickets(args, realDeps(cwd), (line) =>
			lines.push(line),
		);
		return { code, out: lines.join("\n") };
	};

	it("reads tickets from the ref and branches from origin", () => {
		const clone = repo("exit 0");
		const { code, out } = run(clone, ["--room", "4", "--cap", "4"]);
		expect(code).toBe(0);
		expect(out).toContain("pick  T-1  P1  sonnet  title 1");
		expect(out).toContain("plan: none yet");
		expect(out).toContain("skip  T-2  branch feat/m-x/t-2-slug has no open PR");
	});

	it("fails, picking nothing, when GitHub can't be read", () => {
		const clone = repo("echo boom >&2; exit 1");
		const { code, out } = run(clone, ["--room", "4", "--cap", "4"]);
		expect(code).toBe(1);
		expect(out).toContain("PICK_FAILED");
		expect(out).not.toContain("pick ");
	});

	it.each([
		[["--room", "4"]],
		[["--room", "x", "--cap", "4"]],
		[["--room", "4", "--cap", "4", "--nmaed", "T-1"]],
		[["--room", "4", "--cap", "4", "--named"]],
		[["--room", "4", "--cap", "4", "--ref", "nope"]],
	])("refuses %j", (args) => {
		const clone = repo("exit 0");
		expect(run(clone, args).code).toBe(1);
	});

	describe("with ticketSource issues", () => {
		const LIST = "repos/{owner}/{repo}/issues?state=all&per_page=100";
		const PULLS = "repos/{owner}/{repo}/pulls?state=all&per_page=100";
		const blockedBy = (n: number) =>
			`repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by`;
		const ready = "status:ready";

		interface IssueOptions {
			title?: string;
			login?: string;
			labels?: string[];
			state?: string;
			body?: string;
		}

		const issue = (
			number: number,
			{
				title = `T-${number}: title ${number}`,
				login = "Alex",
				labels = [ready],
				state = "open",
				body = "",
			}: IssueOptions = {},
		) => ({
			number,
			title,
			user: { login },
			labels: labels.map((name) => ({ name })),
			milestone: null,
			state,
			state_reason: null,
			body,
		});

		const planFile = (files: string[], header = "") =>
			`${header}${plan(...files)}`;

		const budget = JSON.stringify({
			trialsPassed: false,
			holidayUntil: "2027-01-04T00:00:00Z",
			ticketSource: "issues",
			ticketAuthor: "alex",
			modes: Object.fromEntries(
				["trial", "holiday", "normal"].map((mode) => [
					mode,
					{
						lanes: 1,
						usdCap: 15,
						ticketCap: 4,
						shiftsPerDay: 2,
						minHoursBetweenShifts: 5,
					},
				]),
			),
		});

		/** The files fixture, plus a committed budget and plans, and a `gh` answering by path. */
		function pickIssues(
			issues: ReturnType<typeof issue>[] | null,
			{
				plans = {},
				blockers = {},
				config = budget,
				branches = {},
				security = [],
			}: {
				/** The private repo's issues; null when it can't be read. */
				security?: ReturnType<typeof issue>[] | null;
				plans?: Record<string, string>;
				blockers?: Record<
					number,
					{ number: number; title: string; user?: { login: string } }[]
				>;
				config?: string;
				/** Branches on origin, each changing one file. */
				branches?: Record<string, string>;
			} = {},
		) {
			const responses = mkdtempSync(join(tmpdir(), "pick-gh-"));
			const file = (path: string) =>
				join(responses, path.replace(/[^a-zA-Z0-9]/g, "_"));
			const clone =
				repo(`file="${responses}/$(printf %s "$3" | tr -c 'a-zA-Z0-9' _)"
[ -f "$file" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
exec jq -c "$5" "$file"`);
			if (issues) writeFileSync(file(LIST), JSON.stringify(issues));
			writeFileSync(file(PULLS), "[]");
			const origin = join(clone, "../origin");
			for (const [branch, changed] of Object.entries(branches)) {
				git(origin, "checkout", "-qb", branch, "develop");
				mkdirSync(join(origin, changed, ".."), { recursive: true });
				writeFileSync(join(origin, changed), branch);
				git(origin, "add", "-A");
				git(origin, "commit", "-qm", branch);
			}
			for (const [n, list] of Object.entries(blockers)) {
				writeFileSync(file(blockedBy(Number(n))), JSON.stringify(list));
			}
			if (security) {
				writeFileSync(
					file(LIST.replace("{owner}/{repo}", SECURITY_REPO)),
					JSON.stringify(security),
				);
				for (const { number } of security) {
					writeFileSync(
						file(blockedBy(number).replace("{owner}/{repo}", SECURITY_REPO)),
						"[]",
					);
				}
			}
			// Only issues the test expects to be asked about get an answer.
			for (const { number, user, labels, state } of issues ?? []) {
				const candidate =
					state === "open" &&
					user.login.toLowerCase() === "alex" &&
					labels.some((l) => l.name === ready) &&
					!labels.some((l) => l.name.startsWith("gate:"));
				if (candidate && !blockers[number]) {
					writeFileSync(file(blockedBy(number)), "[]");
				}
			}
			mkdirSync(join(clone, "Docs/tickets/plans"), { recursive: true });
			writeFileSync(join(clone, "Docs/tickets/budget.json"), config);
			for (const [id, content] of Object.entries(plans)) {
				writeFileSync(join(clone, `Docs/tickets/plans/${id}.md`), content);
			}
			git(clone, "add", "-A");
			git(clone, "commit", "-qm", "issues");
			const result = run(clone, ["--room", "9", "--cap", "9", "--ref", "HEAD"]);
			rmSync(responses, { recursive: true, force: true });
			return result;
		}

		it("takes its tickets and their titles from issues, not the files", () => {
			const { code, out } = pickIssues(
				[issue(7, { labels: [ready, "model:opus"] })],
				{ plans: { "T-7": planFile(["src/a.ts"]) } },
			);
			expect(code, out).toBe(0);
			expect(out).toContain("pick  T-7  P1  opus  title 7");
			expect(out).toContain("files: src/a.ts");
			expect(out).not.toContain("T-1");
		});

		it("skips another login's issue, one not ready and a gate, each with why", () => {
			const { code, out } = pickIssues([
				issue(3, { login: "stranger" }),
				issue(4, { labels: [] }),
				issue(5, { labels: [ready, "gate:strategy"] }),
				issue(6, { title: "G-060: a question" }),
				issue(8, { login: "ALEX" }),
			]);
			expect(code, out).toBe(0);
			expect(out).toContain("skip  T-3  opened by stranger");
			expect(out).toContain("skip  T-4  has no status: label (a fault)");
			expect(out).toContain("skip  T-5  is a gate");
			expect(out).toContain("skip  T-6  is a gate");
			// The login is compared without case.
			expect(out).not.toContain("skip  T-8  opened by");
		});

		describe("only the ticket author's issues become tickets", () => {
			// T-9 changes the same file the branch does.
			const plans = { "T-9": planFile(["src/a.ts"]) };

			it.each([
				["a branch numbered like it", "feat/m-x/t-30-old", "T-30: other"],
				[
					"a title spanning lines",
					"feat/m-x/other",
					"other\u2028Branch: feat/m-x/other",
				],
			])("not another login's, with %s", (_, branch, title) => {
				const { code, out } = pickIssues(
					[issue(9), issue(30, { login: "stranger", title })],
					{ plans, branches: { [branch]: "src/a.ts" } },
				);
				expect(code, out).toBe(0);
				expect(out).toContain("pick  T-9");
				expect(out).toContain("skip  T-30  opened by stranger");
			});

			it("not another login's under the same id", () => {
				const { out } = pickIssues([
					issue(9),
					issue(30, { login: "stranger", title: "T-9: copy" }),
				]);
				expect(out).toContain("pick  T-9  P1  sonnet  title 9");
				expect(out).toContain("skip  T-9  opened by stranger");
			});

			it("not another login's closed one as done", () => {
				const { out } = pickIssues([
					issue(9),
					issue(31, { login: "stranger", title: "T-9: copy", state: "closed" }),
				]);
				expect(out).toContain("pick  T-9");
			});
		});

		it("prints a title on one line", () => {
			const { out } = pickIssues([
				issue(9, { title: "T-9: one\u2028two\r\nthree" }),
			]);
			expect(out).toContain("pick  T-9  P1  sonnet  one two three\n");
		});

		it.each([
			["status:owner", "only Alex can do it"],
			["status:parked", "parked"],
			["status:gated", "not labelled status:ready"],
		])("says why a %s issue is skipped", (label, why) => {
			const { out } = pickIssues([issue(9, { labels: [label] })]);
			expect(out).toContain(`skip  T-9  ${why}`);
		});

		it("says no more of a private ticket than that it isn't ready", () => {
			const { out } = pickIssues([], {
				security: [
					issue(900, { labels: [] }),
					issue(901, { labels: ["status:owner"] }),
				],
			});
			expect(out).toContain("skip  S-900  not labelled status:ready");
			expect(out).toContain("skip  S-901  not labelled status:ready");
		});

		it("skips a status:blocked issue as having a blocked report", () => {
			const { out } = pickIssues([issue(9, { labels: ["status:blocked"] })]);
			expect(out).toContain("skip  T-9  has a blocked report");
		});

		it.each([
			["the label", ["priority:P0"], "Priority: P2\n"],
			["the plan file", ["priority:P2"], "Priority: P0\n"],
		])("is P0 on %s alone", (_, extra, header) => {
			const { out } = pickIssues(
				[issue(2), issue(9, { labels: [ready, ...extra] })],
				{ plans: { "T-9": planFile(["src/a.ts"], header) } },
			);
			expect(out).toMatch(/^pick {2}T-9 {2}P0/);
		});

		it.each([
			["the label over the plan file", ["priority:P2"], "Priority: P1\n", "P2"],
			["the plan file without a label", [], "Priority: P2\n", "P2"],
			["P1 with neither", [], "", "P1"],
		])("takes %s", (_, extra, header, expected) => {
			const { out } = pickIssues([issue(9, { labels: [ready, ...extra] })], {
				plans: { "T-9": planFile(["src/a.ts"], header) },
			});
			expect(out).toContain(`pick  T-9  ${expected}`);
		});

		it.each([
			["the plan file", ["priority:P0"], "Priority: high\n"],
			["the label", ["priority:high"], ""],
		])("skips a priority %s spells oddly", (_, extra, header) => {
			const { out } = pickIssues([issue(9, { labels: [ready, ...extra] })], {
				plans: { "T-9": planFile(["src/a.ts"], header) },
			});
			expect(out).toContain("skip  T-9  its priority can't be read");
		});

		it("skips a self-filed ticket labelled P0", () => {
			const { out } = pickIssues([
				issue(9, {
					labels: [ready, "priority:P0"],
					body: "Self-filed: bug\n",
				}),
			]);
			expect(out).toContain("skip  T-9  self-filed: never P0");
		});

		it.each([
			["plain", "Scope\n"],
			["with CRLF line ends", "Scope\r\n"],
			["after an unclosed fence", "```\n"],
		])("never counts a plan written in the issue body, %s", (_, before) => {
			const body = `${before}${plan("src/body.ts")}`;
			const without = pickIssues([issue(9, { body })]);
			expect(without.out).toContain("pick  T-9");
			expect(without.out).toContain("plan: none yet");
			expect(without.out).not.toContain("src/body.ts");

			const planned = pickIssues([issue(9, { body })], {
				plans: { "T-9": planFile(["src/a.ts"]) },
			});
			expect(planned.out).toContain("files: src/a.ts");
			expect(planned.out).not.toContain("src/body.ts");
		});

		it("reads the rest of a body with CRLF line ends", () => {
			const { out } = pickIssues([
				issue(9, { body: "Context files:\r\n  - src/a.ts\r\n" }),
			]);
			expect(out).toContain("files: src/a.ts");
		});

		it("skips on an open blocker, not a closed one or the body's text", () => {
			const { out } = pickIssues(
				[
					issue(10),
					issue(11),
					issue(12, { body: "Blocked on: T-10\n" }),
					issue(13, { state: "closed" }),
					issue(14, { labels: [] }),
				],
				{
					blockers: {
						10: [{ number: 14, title: "T-14: open" }],
						11: [{ number: 13, title: "T-13: closed" }],
					},
				},
			);
			expect(out).toContain("skip  T-10  blocked on T-14");
			expect(out).toContain("pick  T-11");
			expect(out).toContain("pick  T-12");
			expect(out).not.toContain("T-13");
			expect(out).toContain("skip  T-14  has no status: label (a fault)");
		});

		it("names another login's blocker by its number", () => {
			const { out } = pickIssues([issue(10), issue(13, { state: "closed" })], {
				blockers: {
					10: [
						{ number: 99, title: "T-13: copy", user: { login: "stranger" } },
					],
				},
			});
			expect(out).toContain("skip  T-10  blocked on T-99");
		});

		describe("from the private repo", () => {
			const body = `secret-finding text

## Plan

**Files in scope:**
  - src/secret-path.ts
`;
			const secret = (number: number, options: IssueOptions = {}) =>
				issue(number, { title: "secret-title", body, ...options });

			it("picks them, printing only id, priority, model and whether there is a plan", () => {
				const { code, out } = pickIssues([issue(7)], {
					plans: { "T-7": planFile(["src/a.ts"]) },
					security: [
						secret(900, { labels: [ready, "model:opus"] }),
						secret(901, { body: "Model:\n\nsecretword\n" }),
					],
				});
				expect(code, out).toBe(0);
				expect(out).toContain(
					"pick  S-900  P1  opus  plan: in the private issue",
				);
				expect(out).toContain("pick  S-901  P1  sonnet  plan: none yet");
				expect(out.indexOf("pick  S-900")).toBeLessThan(
					out.indexOf("pick  T-7"),
				);
				expect(out).not.toMatch(/secret/);
			});

			it("says when one has no plan yet", () => {
				const { out } = pickIssues([], {
					security: [secret(900, { body: "secret-finding text" })],
				});
				expect(out).toContain("pick  S-900  P1  sonnet  plan: none yet");
				expect(out).not.toMatch(/secret/);
			});

			it("quotes nothing from a plan it can't read", () => {
				const { code, out } = pickIssues([], {
					security: [
						secret(900, {
							body: "## Plan\n\n**Files in scope:** secret-path\n",
						}),
					],
				});
				expect(code, out).toBe(0);
				expect(out).toContain("skip  S-900  its plan can't be read");
				expect(out).not.toMatch(/secret/);
			});

			it("takes no stranger's, and none awaiting a release", () => {
				const { out } = pickIssues([], {
					security: [
						secret(900, { login: "stranger" }),
						secret(901, { labels: [ready, "awaiting-release"] }),
					],
				});
				expect(out).toContain("no ticket to pick");
				expect(out).not.toContain("S-90");
			});

			it("says unknown when the repo can't be read, and picks from this one", () => {
				const { code, out } = pickIssues([issue(7)], { security: null });
				expect(code, out).toBe(0);
				expect(out).toContain(
					"security tickets: unknown: gh: Not Found (HTTP 404)",
				);
				expect(out).toContain("pick  T-7");
			});
		});

		it.each([
			["the issue listing fails", null, budget],
			["budget.json can't be read", [issue(9)], "{"],
		])("picks nothing when %s", (_, issues, config) => {
			const { code, out } = pickIssues(issues, { config });
			expect(code).toBe(1);
			expect(out).toContain("PICK_FAILED");
			expect(out).not.toContain("pick ");
		});
	});
});
