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
import { afterEach, describe, expect, it, vi } from "vitest";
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
	/** False for a ticket nobody has planned yet. */
	planned?: boolean;
}

function ticket(
	n: number,
	{
		dir = "queue",
		priority = "P1",
		files = [`src/f${n}.ts`],
		extra = "",
		scope = "do it",
		planned = true,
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
${planned ? plan(...files) : ""}`,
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
		planMissing: false,
		planAge: () => null,
		...overrides,
	});

const picked = (result: ReturnType<typeof pickTickets>) =>
	result.picks.map((p) => p.id);
const reason = (result: ReturnType<typeof pickTickets>, id: string) =>
	result.skips.find((s) => s.id === id)?.reason ?? "";
const banner = "**⚠️ NOT ELIGIBLE FOR AUTONOMOUS NIGHTLY EXECUTION.**";
const pilotBranch = "feat/m-codex-pilot/t-30-claim";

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
		content: secret(900).content.replaceAll("src/f900.ts", file),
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
		[`${banner} Alex runs it.`, "not eligible"],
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
		const bad = ticket(1, { planned: false });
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
	it("keeps file-mode overlap checks without issuing pilot decisions", () => {
		const held = ticket(30, { extra: banner });
		held.content = held.content.replace("feat/m-x/t-30-slug", pilotBranch);
		const result = pick(
			[held, ticket(6, { files: ["src/f30.ts"] }), ticket(7), ticket(8)],
			{
				only: new Set(["T-6", "T-7", "T-8"]),
				branches: [pilotBranch],
				branchFiles: () => ["src/f7.ts"],
			},
		);
		expect(picked(result)).toEqual(["T-8"]);
		expect(reason(result, "T-6")).toBe("shares src/f30.ts with T-30");
		expect(reason(result, "T-7")).toBe("shares src/f7.ts with T-30");
		expect(result.recovery).toEqual([]);
	});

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
		const one = ticket(1, { files: ["src/read.ts"], planned: false });
		one.content += plan("`src/a.ts` (new)");
		const two = ticket(2, { files: ["src/read.ts"], planned: false });
		two.content += plan("src/b.ts");
		const result = pick([one, two]);
		expect(picked(result)).toEqual(["T-1", "T-2"]);
		expect(result.picks[0]?.files).toEqual(["src/a.ts"]);
	});

	it("matches a plan's globs, and counts one over the schema as a migration", () => {
		const one = ticket(1, { planned: false });
		one.content += plan("packages/core/src/db/**");
		const two = ticket(2, { planned: false });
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
		const unplanned = [1, 2].map((n) => ticket(n, { files, planned: false }));
		expect(picked(pick(unplanned, { planMissing: true }))).toEqual([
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

describe("a ticket with no plan", () => {
	const bare = (n: number, options: TicketOptions = {}) =>
		ticket(n, { planned: false, ...options });
	const secret: TicketDoc = {
		...bare(900),
		id: "S-900",
		priority: "P1",
		private: true,
	};

	it("is skipped, private and named ones too", () => {
		const result = pick([bare(1), secret, bare(3), ticket(4)], {
			named: new Set(["T-3"]),
		});
		expect(picked(result)).toEqual(["T-4"]);
		expect(result.unplanned).toEqual(["S-900", "T-1", "T-3"]);
		expect(result.skips).toEqual([]);
	});

	it("keeps its own skip line with --only", () => {
		const result = pick([bare(1)], {
			only: new Set(["T-1"]),
			named: new Set(["T-1"]),
		});
		expect(reason(result, "T-1")).toBe("no plan yet");
		expect(result.unplanned).toEqual([]);
	});

	it("gives its status, gates and blockers as the reason first", () => {
		const result = pick([bare(1, { extra: "Gated on: G-004" })]);
		expect(reason(result, "T-1")).toBe("gated on G-004");
	});

	it("is what --plan missing picks, and a planned one is skipped", () => {
		const result = pick([bare(1), secret, ticket(2)], { planMissing: true });
		expect(picked(result)).toEqual(["S-900", "T-1"]);
		expect(reason(result, "T-2")).toBe("already planned");
		expect(result.unplanned).toEqual([]);
	});

	it("isn't held by the cleanup cap under --plan missing when named", () => {
		const cleanup = bare(1, { extra: "Self-filed: cleanup" });
		const byName = pick([cleanup], {
			planMissing: true,
			cap: 1,
			room: 1,
			only: new Set(["T-1"]),
			named: new Set(["T-1"]),
		});
		expect(picked(byName)).toEqual(["T-1"]);
		const unnamed = pick([cleanup], { planMissing: true, cap: 1, room: 1 });
		expect(picked(unnamed)).toEqual([]);
		expect(reason(unnamed, "T-1")).toContain("self-filed cleanup is capped");
	});

	it("is still held by the cleanup cap, named or not, in a shift", () => {
		const cleanup = ticket(1, { extra: "Self-filed: cleanup" });
		const result = pick([cleanup], { cap: 1, named: new Set(["T-1"]) });
		expect(reason(result, "T-1")).toContain("self-filed cleanup is capped");
	});
});

describe("a plan older than a change to its files", () => {
	const since = "0123456789abcdef0123456789abcdef01234567";
	const planAge =
		(...changed: string[]) =>
		() => ({ since, changed });

	it.each([
		["by path", "src/a.ts", "src/a.ts"],
		["by glob", "src/**/*.ts", "src/x/y.ts"],
		["by folder", "src/c/", "src/c/d.ts"],
	])("names a listed file that changed, %s", (_, entry, changed) => {
		const result = pick([ticket(1, { files: [entry] })], {
			planAge: planAge(changed, "other.md"),
		});
		expect(result.picks[0]?.check).toEqual({ since, changed: [changed] });
	});

	it("isn't marked for a change outside its list", () => {
		const result = pick([ticket(1)], { planAge: planAge("other.md") });
		expect(result.picks[0]?.check).toBeUndefined();
	});

	it("says when the history can't tell", () => {
		const result = pick([ticket(1)], { planAge: () => "unknown" });
		expect(result.picks[0]?.check).toBe("unknown");
	});

	it("isn't asked about a private ticket's", () => {
		const secret: TicketDoc = {
			...ticket(900),
			id: "S-900",
			priority: "P1",
			private: true,
		};
		const result = pick([secret], { planAge: () => "unknown" });
		expect(result.picks[0]?.check).toBeUndefined();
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
		return result.stdout.trim();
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
		expect(out).toContain("files: src/f1.ts");
		// A plan in a ticket file has no age.
		expect(out).not.toContain("check first");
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
		[["--room", "4", "--cap", "4", "--plan", "present"]],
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
			milestone?: string;
		}

		const issue = (
			number: number,
			{
				title = `T-${number}: title ${number}`,
				login = "Alex",
				labels = [ready],
				state = "open",
				body = "",
				milestone,
			}: IssueOptions = {},
		) => ({
			number,
			title,
			user: { login },
			labels: labels.map((name) => ({ name })),
			milestone: milestone ? { title: milestone } : null,
			state,
			state_reason: null,
			body,
		});

		const planFile = (files: string[], header = "") =>
			`${header}${plan(...files)}`;

		const pull = (
			head: string,
			overrides: Partial<PullRequest> & {
				draft?: boolean | null;
				author?: string;
				body?: string;
				ci?: string;
			} = {},
		) => {
			const p = pr(44, head, overrides);
			const repo = { full_name: "owner/project" };
			return {
				...p,
				head: {
					ref: head,
					repo: p.sameRepo ? repo : { full_name: "fork/project" },
				},
				base: { ref: p.base, repo },
				user: { login: overrides.author ?? "ALEX" },
				draft: overrides.draft === undefined ? true : overrides.draft,
			};
		};

		type Files = Record<string, string>;
		/** Writes and commits, and gives the commit. */
		const commit = (cwd: string, files: Files) => {
			for (const [path, content] of Object.entries(files)) {
				mkdirSync(join(cwd, path, ".."), { recursive: true });
				writeFileSync(join(cwd, path), content);
			}
			git(cwd, "add", "-A");
			git(cwd, "commit", "-qm", "change");
			return git(cwd, "rev-parse", "HEAD");
		};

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
				pulls = [],
				prFiles = [],
				security = [],
				unplanned = [],
				before,
				after,
				args = [],
				clone: recloned,
			}: {
				/** Ids to leave without a plan; the other issues each get one. */
				unplanned?: string[];
				/** Committed before the plans, and after them. */
				before?: (commit: (files: Files) => string) => Files | undefined;
				after?: (commit: (files: Files) => string) => void;
				args?: string[];
				/** Runs the pick in another clone made from the finished one. */
				clone?: (from: string) => string;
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
				pulls?: ReturnType<typeof pull>[];
				prFiles?: string[] | null;
			} = {},
		) {
			const responses = mkdtempSync(join(tmpdir(), "pick-gh-"));
			const file = (path: string) =>
				join(responses, path.replace(/[^a-zA-Z0-9]/g, "_"));
			const clone =
				repo(`file="${responses}/$(printf %s "$3" | tr -c 'a-zA-Z0-9' _)"
[ -f "$file" ] || { echo "gh: Not Found (HTTP 404)" >&2; exit 1; }
exec jq -rc "$5" "$file"`);
			if (issues) writeFileSync(file(LIST), JSON.stringify(issues));
			writeFileSync(file(PULLS), JSON.stringify(pulls));
			if (prFiles) {
				for (const { number } of pulls) {
					writeFileSync(
						file(`repos/{owner}/{repo}/pulls/${number}/files?per_page=100`),
						JSON.stringify(prFiles.map((filename) => ({ filename }))),
					);
				}
			}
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
			const committed = (files: Files) => commit(clone, files);
			const early = before?.(committed);
			const all: Files = {};
			for (const { title } of issues ?? []) {
				const id = title.match(/^T-\d+/)?.[0];
				if (id && !unplanned.includes(id)) {
					all[id] = planFile([`src/f${id.slice(2)}.ts`]);
				}
			}
			const planFiles = Object.entries({ ...all, ...plans, ...early }).map(
				([id, content]) => [`Docs/tickets/plans/${id}.md`, content],
			);
			committed({
				"Docs/tickets/budget.json": config,
				...Object.fromEntries(planFiles),
			});
			after?.(committed);
			const result = run(recloned ? recloned(clone) : clone, [
				...["--room", "9", "--cap", "9", "--ref", "HEAD"],
				...args,
			]);
			rmSync(responses, { recursive: true, force: true });
			return result;
		}

		describe("supervised recovery", () => {
			const declaration = `Branch: ${pilotBranch}`;
			const claim = (overrides: IssueOptions = {}) =>
				issue(30, {
					labels: ["status:in-progress"],
					milestone: "M-CODEX-PILOT",
					body: `${banner}\r\n${declaration}`,
					...overrides,
				});
			const branches = { [pilotBranch]: "src/f7.ts" };
			const pullLine = "recovery  T-30  PR #44";
			const branchLine = `recovery  T-30  branch ${pilotBranch}`;

			it.each([
				["draft without notes", {}, "hold  supervised draft"],
				[
					"draft with notes",
					{ body: "Done. Ready for review." },
					"hold  supervised draft",
				],
				["red draft", { ci: "failure" }, "hold  supervised draft"],
				["ready PR", { draft: false }, "review-only  supervised handoff"],
				[
					"red ready PR",
					{ draft: false, ci: "failure" },
					"review-only  supervised handoff",
				],
			] as const)(
				"reports a %s before ordinary picks",
				(_, metadata, expected) => {
					const { code, out } = pickIssues(
						[claim(), issue(6), issue(7), issue(8)],
						{
							branches,
							pulls: [pull(pilotBranch, metadata)],
							prFiles: ["src/f7.ts"],
							plans: { "T-6": planFile(["src/f30.ts"]) },
							args: ["--only", "T-6", "--only", "T-7", "--only", "T-8"],
						},
					);
					expect(code, out).toBe(0);
					expect(out.split("\n")[0]).toBe(`${pullLine}  ${expected}`);
					expect(out).toContain("skip  T-6  shares src/f30.ts with PR #44");
					expect(out).toContain("skip  T-7  shares src/f7.ts with PR #44");
					expect(out).toContain("pick  T-8");
				},
			);

			it("holds an old origin branch even when a fork claims its name", ({
				onTestFinished,
			}) => {
				vi.stubEnv("GIT_COMMITTER_DATE", "2001-01-01T00:00:00Z");
				onTestFinished(() => {
					vi.unstubAllEnvs();
				});
				const { out } = pickIssues([claim(), issue(7)], {
					branches,
					pulls: [pull(pilotBranch, { draft: false, sameRepo: false })],
					prFiles: null,
				});
				expect(out.split("\n")[0]).toBe(
					`${branchLine}  hold  supervised branch`,
				);
				expect(out).not.toContain("PR #44");
				expect(out).toContain("skip  T-30  not labelled status:ready");
				expect(out).toContain("skip  T-7  shares src/f7.ts with T-30");
			});

			it.each([
				["missing issue", [], "no trusted open ticket"],
				[
					"a second ticket declaring the same branch",
					[claim(), issue(31, { body: declaration })],
					"conflicting tickets",
				],
				[
					"conflicting branch declarations",
					[claim({ body: `${banner}\n${declaration}\n${declaration}-other` })],
					"branch declaration missing or mismatched",
				],
				[
					"closed issue",
					[claim({ state: "closed" })],
					"no trusted open ticket",
				],
				[
					"untrusted issue",
					[claim({ login: "other" })],
					"no trusted open ticket",
				],
				[
					"wrong milestone",
					[claim({ milestone: "M-X" })],
					"pilot milestone missing",
				],
				["no status", [claim({ labels: [] })], "missing status:in-progress"],
				[
					"ready status",
					[claim({ labels: [ready] })],
					"missing status:in-progress",
				],
				[
					"banner only in plan",
					[claim({ body: `${declaration}\n## Plan\n${banner}` })],
					"interactive banner missing",
				],
				[
					"no declared branch",
					[claim({ body: banner })],
					"branch declaration missing or mismatched",
				],
				[
					"wrong branch",
					[claim({ body: `${banner}\n${declaration}-other` })],
					"branch declaration missing or mismatched",
				],
			] as const)("defers a pilot branch with %s", (_, issues, why) => {
				const { code, out } = pickIssues([...issues], { branches });
				expect(code, out).toBe(0);
				expect(out.split("\n")[0]).toBe(`${branchLine}  defer  ${why}`);
			});

			it.each([
				[
					"another author",
					{ draft: false, author: "other" },
					"PR author unverified",
				],
				["unknown draft state", { draft: null }, "draft state unknown"],
			] as const)("defers a PR with %s", (_, metadata, why) => {
				const { out } = pickIssues([claim()], {
					branches,
					pulls: [pull(pilotBranch, metadata)],
				});
				expect(out.split("\n")[0]).toBe(`${pullLine}  defer  ${why}`);
			});

			it("requires a matching origin branch before review", () => {
				const { out } = pickIssues([claim()], {
					pulls: [pull(pilotBranch, { draft: false })],
				});
				expect(out.split("\n")[0]).toBe(
					`${pullLine}  defer  origin branch missing`,
				);
			});

			const onlyOverlapping = {
				plans: { "T-6": planFile(["src/f30.ts"]) },
				args: ["--only", "T-6"],
			};

			it.each([true, false])(
				"reserves a mismatched claim's scope (PR: %s)",
				(withPr) => {
					const other = "feat/m-codex-pilot/t-31-claim";
					const { out } = pickIssues(
						[claim({ body: `${banner}\nBranch: ${other}` }), issue(6)],
						{
							...onlyOverlapping,
							branches: { [other]: "src/f8.ts" },
							pulls: withPr ? [pull(other, { draft: false })] : [],
						},
					);
					const target = withPr ? "PR #44" : `branch ${other}`;
					expect(out.split("\n")[0]).toBe(
						`recovery  T-31  ${target}  defer  ticket id mismatch`,
					);
					expect(out).toContain("skip  T-6  shares src/f30.ts with T-30");
				},
			);

			it("reserves both claims on a disputed origin branch", () => {
				const { out } = pickIssues(
					[claim(), issue(31, { body: declaration }), issue(6), issue(9)],
					{
						branches,
						plans: {
							...onlyOverlapping.plans,
							"T-9": planFile(["src/f31.ts"]),
						},
						args: [...onlyOverlapping.args, "--only", "T-9"],
					},
				);
				expect(out).toContain("skip  T-6  shares src/f30.ts with T-30");
				expect(out).toContain("skip  T-9  shares src/f31.ts with T-31");
			});

			const cloudBranch = "claude/t-30-claim";
			it("defers a declared cloud fallback without a verifiable id", () => {
				const head = "claude/unknown";
				const { out } = pickIssues(
					[claim({ body: `${banner}\nBranch: ${head}` }), issue(6)],
					{
						...onlyOverlapping,
						branches: { [head]: "src/f8.ts" },
						pulls: [pull(head, { title: "T-30: example", draft: false })],
					},
				);
				expect(out.split("\n")[0]).toBe(
					`${pullLine}  defer  branch ticket id unknown`,
				);
				expect(out).toContain("skip  T-6  shares src/f30.ts with PR #44");
			});

			it("holds a declared cloud fallback draft", () => {
				const { out } = pickIssues(
					[claim({ body: `${banner}\nBranch: ${cloudBranch}` }), issue(6)],
					{
						...onlyOverlapping,
						branches: { [cloudBranch]: "src/f8.ts" },
						pulls: [pull(cloudBranch)],
					},
				);
				expect(out.split("\n")[0]).toBe(`${pullLine}  hold  supervised draft`);
				expect(out).toContain("skip  T-6  shares src/f30.ts with T-30");
			});

			it.each([true, false])(
				"defers a cloud fallback branch without relying on the PR title (PR: %s)",
				(withPr) => {
					const { out } = pickIssues([claim(), issue(6)], {
						...onlyOverlapping,
						branches: { [cloudBranch]: "src/f8.ts" },
						pulls: withPr
							? [pull(cloudBranch, { title: "Unrelated words" })]
							: [],
					});
					const target = withPr ? "PR #44" : `branch ${cloudBranch}`;
					expect(out.split("\n")[0]).toBe(
						`recovery  T-30  ${target}  defer  branch declaration missing or mismatched`,
					);
					expect(out).toContain("skip  T-6  shares src/f30.ts with T-30");
				},
			);

			it("defers conflicting branches and keeps both diffs in flight", () => {
				const other = "fix/m-x/t-30-other";
				const { out } = pickIssues([claim(), issue(7), issue(8)], {
					branches: { ...branches, [other]: "src/f8.ts" },
					pulls: [pull(pilotBranch, { draft: false })],
					prFiles: ["src/f7.ts"],
				});
				expect(out).toContain(`${pullLine}  defer  conflicting branches`);
				expect(out).toContain(
					`branch ${other}  defer  branch declaration missing or mismatched`,
				);
				expect(out).toContain("skip  T-7  shares src/f7.ts with PR #44");
				expect(out).toContain("skip  T-8  shares src/f8.ts with T-30");
			});

			it.each(["feat/m-x/t-9-ordinary", "claude/t-9-ordinary"])(
				"leaves ordinary work on %s to normal recovery despite a pilot title or prose",
				(head) => {
					const { code, out } = pickIssues(
						[
							claim(),
							issue(9, {
								milestone: "M-X",
								body: `${banner}\nBranch: ${head}`,
							}),
						],
						{
							branches: { [head]: "src/f9.ts" },
							pulls: [
								pull(head, {
									title: "T-30: supervised",
									body: banner,
									draft: false,
								}),
							],
						},
					);
					expect(code, out).toBe(0);
					expect(out).not.toContain("recovery");
					expect(out).toContain("skip  T-9  open PR #44: unfinished work");
				},
			);

			it("prints no decisions when the PR files read fails", () => {
				const { code, out } = pickIssues([claim()], {
					branches,
					pulls: [pull(pilotBranch)],
					prFiles: null,
				});
				expect(code).toBe(1);
				expect(out).toMatch(/^PICK_FAILED:/);
				expect(out).not.toContain("recovery");
			});
		});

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
			const without = pickIssues([issue(9, { body })], {
				unplanned: ["T-9"],
				args: ["--plan", "missing"],
			});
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
			const { out } = pickIssues(
				[issue(9, { body: "Context files:\r\n  - src/a.ts\r\n" })],
				{ unplanned: ["T-9"], args: ["--plan", "missing"] },
			);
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

		it("lists the tickets without a plan on one line, and with --plan missing", () => {
			const tickets = [issue(7), issue(8), issue(9)];
			const unplanned = ["T-7", "T-9"];
			const shift = pickIssues(tickets, { unplanned });
			expect(shift.out).toContain("no plan yet: T-7, T-9");
			expect(shift.out).not.toContain("skip  T-7");
			expect(shift.out).toContain("pick  T-8");

			const missing = pickIssues(tickets, {
				unplanned,
				args: ["--plan", "missing"],
			});
			expect(missing.out).toContain("pick  T-7");
			expect(missing.out).toContain("pick  T-9");
			expect(missing.out).toContain("skip  T-8  already planned");
		});

		it("lists every --only id, past the shift's cap, given that room and cap", () => {
			const numbers = [11, 12, 13, 14, 15, 16];
			const { out } = pickIssues(
				numbers.map((n) => issue(n)),
				{
					unplanned: numbers.map((n) => `T-${n}`),
					args: [
						...["--plan", "missing", "--room", "6", "--cap", "6"],
						...numbers.flatMap((n) => ["--only", `T-${n}`]),
					],
				},
			);
			expect(out.match(/^pick /gm)).toHaveLength(6);
		});

		describe("a plan's age", () => {
			const listed = { "T-9": planFile(["src/a.ts", "src/lib/**"]) };
			const marked = (out: string) =>
				out.match(/plan: check first, changed since (\w+): (.*)$/m);

			it("names the listed files changed after the plan, by path and glob", () => {
				let planned = "";
				const { code, out } = pickIssues([issue(9)], {
					plans: listed,
					after: (commit) => {
						planned = git(join(root as string, "clone"), "rev-parse", "HEAD");
						commit({
							"src/a.ts": "1",
							"src/lib/deep/b.ts": "1",
							"src/other.ts": "1",
						});
					},
				});
				expect(code, out).toBe(0);
				expect(marked(out)?.[1]).toBe(planned.slice(0, 8));
				expect(marked(out)?.[2]).toBe("src/a.ts, src/lib/deep/b.ts");
			});

			it("names a listed file that was renamed", () => {
				const { out } = pickIssues([issue(9)], {
					plans: listed,
					before: (commit) => {
						commit({ "src/a.ts": "one\ntwo\nthree\n" });
						return undefined;
					},
					after: () => {
						const clone = join(root as string, "clone");
						git(clone, "mv", "src/a.ts", "src/moved.ts");
						git(clone, "commit", "-qm", "move");
					},
				});
				expect(marked(out)?.[2]).toBe("src/a.ts");
			});

			it("leaves out a change outside the list, or before the plan", () => {
				const { out } = pickIssues([issue(9)], {
					plans: listed,
					before: (commit) => {
						commit({ "src/a.ts": "1" });
						return undefined;
					},
					after: (commit) => commit({ "src/other.ts": "1" }),
				});
				expect(out).toContain("pick  T-9");
				expect(out).not.toContain("check first");
			});

			const checked = (sha: string) =>
				planFile(["src/a.ts", "src/b.ts"], `Priority: P1\nChecked: ${sha}\n`);

			it("counts from the Checked: commit, not the plan's last edit", () => {
				const { out } = pickIssues([issue(9)], {
					before: (commit) => {
						commit({ "src/a.ts": "1" });
						const sha = commit({ "src/other.ts": "1" });
						commit({ "src/b.ts": "1" });
						return { "T-9": checked(sha) };
					},
				});
				expect(marked(out)?.[2]).toBe("src/b.ts");
			});

			it.each([
				["no commit", "0".repeat(40)],
				["not a sha", "--all"],
			])("falls back to the last edit when Checked: is %s", (_, sha) => {
				const { out } = pickIssues([issue(9)], {
					plans: { "T-9": checked(sha) },
					before: (commit) => {
						commit({ "src/a.ts": "1" });
						return undefined;
					},
					after: (commit) => commit({ "src/b.ts": "1" }),
				});
				expect(marked(out)?.[2]).toBe("src/b.ts");
			});

			it("falls back when Checked: isn't in the ref's history", () => {
				const { out } = pickIssues([issue(9)], {
					before: () => {
						const clone = join(root as string, "clone");
						git(clone, "checkout", "-qb", "side");
						git(clone, "commit", "-qm", "side", "--allow-empty");
						const sha = git(clone, "rev-parse", "HEAD");
						git(clone, "checkout", "-q", "-");
						return { "T-9": checked(sha) };
					},
					after: (commit) => commit({ "src/b.ts": "1" }),
				});
				expect(marked(out)?.[2]).toBe("src/b.ts");
			});

			const shallow = (from: string) => {
				const to = join(root as string, "shallow");
				git(
					root as string,
					...["clone", "-q", "--depth", "1", `file://${from}`, to],
				);
				return to;
			};
			const changedThenOther = {
				plans: listed,
				after: (commit: (files: Files) => string) => {
					commit({ "src/a.ts": "1" });
					commit({ "src/other.ts": "1" });
				},
				clone: shallow,
			};

			it("fetches a shallow clone's history first", () => {
				const { out } = pickIssues([issue(9)], changedThenOther);
				expect(marked(out)?.[2]).toBe("src/a.ts");
			});

			it("says the age is unknown when the history can't be fetched", () => {
				const real = spawnSync("sh", ["-c", "command -v git"], {
					encoding: "utf-8",
				}).stdout.trim();
				const { code, out } = pickIssues([issue(9)], {
					...changedThenOther,
					clone: (from) => {
						const to = shallow(from);
						const wrapper = join(root as string, "bin/git");
						writeFileSync(
							wrapper,
							`#!/bin/sh\ncase "$*" in *--unshallow*) exit 1;; esac\nexec ${real} "$@"\n`,
						);
						chmodSync(wrapper, 0o755);
						return to;
					},
				});
				expect(code, out).toBe(0);
				expect(out).toContain("plan: check first, its age is unknown");
			});

			it("adds nothing under a private pick", () => {
				const { out } = pickIssues([], {
					security: [
						issue(900, {
							title: "secret-title",
							body: plan("src/a.ts"),
						}),
					],
					after: (commit) => commit({ "src/a.ts": "1" }),
				});
				expect(out).toContain(
					"pick  S-900  P1  sonnet  plan: in the private issue",
				);
				expect(out).not.toContain("check first");
			});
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
				expect(out).toContain("no plan yet: S-901");
				expect(out.indexOf("pick  S-900")).toBeLessThan(
					out.indexOf("pick  T-7"),
				);
				expect(out).not.toMatch(/secret/);
			});

			it("says when one has no plan yet", () => {
				const { out } = pickIssues([], {
					security: [secret(900, { body: "secret-finding text" })],
					args: ["--plan", "missing"],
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
