import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChangedFile } from "./guard-utils.js";
import {
	APPROVAL_LABEL,
	type HumanListDeps,
	decideApproval,
	destructiveSql,
	mcpContractMatches,
	runHumanListGuard,
} from "./human-list-guard.js";

function deps(
	changed: ChangedFile[],
	head: Record<string, string> = {},
	overrides: Partial<HumanListDeps> = {},
): HumanListDeps {
	return {
		baseBranchName: "develop",
		labels: [],
		changedFiles: () => changed,
		readFile: (path) => head[path] ?? null,
		readBaseFile: () => null,
		changedLines: () => [],
		headBranch: "",
		prTitle: "",
		baseTickets: () => [],
		linkedPaths: () => [],
		mcpContractBreakingChanges: () => [],
		headSha: "head",
		prNumber: "7",
		approvalEvidence: () => ({
			labelEvents: [labeled("2026-01-01T00:00:00Z")],
			runs: [run("head", "2026-01-01T00:00:05Z")],
		}),
		...overrides,
	};
}

const labeled = (created_at: string, name = APPROVAL_LABEL) => ({
	event: "labeled",
	created_at,
	label: { name },
});
const run = (
	head_sha: string,
	created_at: string,
	display_title = `human-list labeled ${APPROVAL_LABEL} #7`,
) => ({ head_sha, created_at, display_title });

const modified = (path: string): ChangedFile => ({ path, status: "modified" });
const added = (path: string): ChangedFile => ({ path, status: "added" });

function rules(d: HumanListDeps): string[] {
	return runHumanListGuard(d).matches.map((m) => m.rule);
}

const MIGRATION = "packages/core/src/db/migrations/0099_x.sql";

describe("migrations rule", () => {
	it("fails a new migration that drops a column, naming the rule and file", () => {
		const result = runHumanListGuard(
			deps([added(MIGRATION)], {
				[MIGRATION]: 'ALTER TABLE "a" DROP COLUMN "b";',
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.matches).toEqual([
			expect.objectContaining({ rule: "migrations", file: MIGRATION }),
		]);
	});

	it.each([
		'ALTER TABLE "a" RENAME COLUMN "b" TO "c";',
		'ALTER TABLE "a" ALTER COLUMN "b" SET DATA TYPE integer;',
		"alter table a alter b type text;",
		'ALTER TABLE "a" ALTER COLUMN "b" SET NOT NULL;',
		'DELETE FROM "a";',
		"TRUNCATE a;",
		'UPDATE "a" SET "b" = 1;',
		"SELECT '--'; DROP TABLE a;",
		"DO $$ BEGIN EXECUTE 'DROP TABLE a'; END $$;",
		"SELECT $$it's$$; DROP TABLE a; SELECT '';",
		"SELECT $tag$ -- $tag$; DROP TABLE a;",
		"SELECT E'it\\'s'; DROP TABLE a; SELECT '';",
		"DO $$ BEGIN DELETE FROM a; END $$;",
		"CREATE FUNCTION f() RETURNS void AS $f$ TRUNCATE a $f$ LANGUAGE sql;",
		"EXECUTE $q$DROP TABLE a$q$;",
	])("flags %s", (sql) => {
		expect(destructiveSql(sql)).not.toBeNull();
	});

	it.each([
		'ALTER TABLE "a" ADD COLUMN "updated_at" timestamp;',
		'CREATE TABLE "a" ("id" uuid, "delete" text);',
		'ALTER TABLE "a" ADD CONSTRAINT "fk" FOREIGN KEY ("b") REFERENCES "c"("id") ON DELETE cascade ON UPDATE no action;',
		'ALTER TABLE "a" ADD CONSTRAINT "fk" FOREIGN KEY ("b") REFERENCES "c"("id") ON DELETE set null;',
		"-- DROP TABLE a;\n/* TRUNCATE b; */\nCREATE TABLE c (id int);",
		"CREATE TYPE action AS ENUM('create','update','delete');",
		"ALTER TYPE entity_type ADD VALUE 'rule';",
		"INSERT INTO t (a) VALUES ($$drop the sword$$);",
		"INSERT INTO t (a) VALUES (E'don\\'t delete');",
		'INSERT INTO "a" ("id") VALUES (1) ON CONFLICT ("id") DO UPDATE SET "n" = 2;',
		'CREATE TRIGGER t BEFORE UPDATE ON "a" FOR EACH ROW EXECUTE FUNCTION f();',
		"CREATE TRIGGER t AFTER INSERT OR UPDATE OF a, b ON c EXECUTE FUNCTION f();",
	])("passes %s", (sql) => {
		expect(destructiveSql(sql)).toBeNull();
	});

	it("passes a PR with an additive migration", () => {
		const result = runHumanListGuard(
			deps([added(MIGRATION)], {
				[MIGRATION]: 'CREATE TABLE "a" ("id" uuid);',
			}),
		);
		expect(result).toEqual({ ok: true, approved: false, matches: [] });
	});

	it.each(["modified", "deleted"] as const)(
		"always matches a %s existing migration",
		(status) => {
			expect(rules(deps([{ path: MIGRATION, status }]))).toEqual([
				"migrations",
			]);
		},
	);
});

describe("auth and secrets rule", () => {
	it.each([
		"apps/server/src/routes/mcp-oauth.routes.ts",
		"apps/server/src/routes/web-auth.routes.ts",
		"apps/server/src/routes/mcp-http.routes.ts",
		"packages/core/src/services/mcp-oauth.service.ts",
		"packages/core/src/services/web-session.service.ts",
		"apps/server/src/lib/attempt-limiter.ts",
		"apps/server/src/lib/client-address.ts",
		".env.example",
		"apps/web/.env.production",
		"deploy/env.prod.example",
		"fly.prod.toml",
	])("matches %s", (path) => {
		expect(rules(deps([modified(path)]))).toEqual(["auth-and-secrets"]);
	});

	it.each([
		"apps/server/src/routes/mcp-oauth.routes.test.ts",
		"apps/server/src/lib/attempt-limiter.test.ts",
		"packages/core/src/services/mcp-oauth.service.test.ts",
	])("does not match test-only %s", (path) => {
		expect(rules(deps([modified(path)]))).toEqual([]);
	});

	it.each([
		"	{ preHandler: (request, reply) => requireBearerToken(db, request) },",
		'	scope.addHook("preHandler", check);',
		"	app.register(cors, {",
		"		origin: process.env.CORS_ORIGIN || true,",
		"	const accessPassphrase = x;",
		"		trustProxy: true,",
		"		signInLimiter: createAttemptLimiter(),",
	])("matches an access-control line in server wiring: %s", (line) => {
		for (const path of [
			"apps/server/src/server.ts",
			"apps/server/src/trpc.ts",
		]) {
			const d = deps([modified(path)], {}, { changedLines: () => [line] });
			expect(rules(d)).toEqual(["auth-and-secrets"]);
		}
	});

	it("passes an ordinary edit to server wiring", () => {
		const d = deps(
			[modified("apps/server/src/server.ts")],
			{},
			{
				changedLines: () => ['	app.register(healthRoutes, { prefix: "/h" });'],
			},
		);
		expect(rules(d)).toEqual([]);
	});

	it("does not match game-session files", () => {
		expect(
			rules(
				deps([
					modified("packages/core/src/services/session.service.ts"),
					modified("apps/server/src/routers/session.ts"),
				]),
			),
		).toEqual([]);
	});
});

describe("breaking MCP rule", () => {
	const TOOL = "packages/mcp/src/tools/help.ts";
	const register = (name: string) =>
		`server.registerTool(\n\t"${name}",\n\t{},\n);`;
	const mcp = (
		changed: ChangedFile[],
		base: Record<string, string>,
		head: Record<string, string>,
	) => deps(changed, head, { readBaseFile: (p) => base[p] ?? null });

	it("matches a renamed tool", () => {
		const result = runHumanListGuard(
			mcp(
				[modified(TOOL)],
				{ [TOOL]: register("help") },
				{ [TOOL]: register("assist") },
			),
		);
		expect(result.matches).toEqual([
			{ rule: "mcp-breaking", file: TOOL, detail: 'tool "help" removed' },
		]);
	});

	it("matches a deleted tool file", () => {
		expect(
			rules(
				mcp(
					[{ path: TOOL, status: "deleted" }],
					{ [TOOL]: register("help") },
					{},
				),
			),
		).toEqual(["mcp-breaking"]);
	});

	it("passes a tool moved to another file, or a new tool", () => {
		const moved = "packages/mcp/src/tools/help2.ts";
		expect(
			rules(
				mcp(
					[{ path: TOOL, status: "deleted" }, added(moved)],
					{ [TOOL]: register("help") },
					{ [moved]: register("help") + register("new_one") },
				),
			),
		).toEqual([]);
	});

	it("reports what the contract hook returns", () => {
		const extra = { rule: "mcp-breaking", file: "x", detail: "y" } as const;
		expect(
			runHumanListGuard(
				deps([], {}, { mcpContractBreakingChanges: () => [extra] }),
			).matches,
		).toEqual([extra]);
	});
});

describe("MCP contract snapshot rule", () => {
	const PATH = "packages/mcp/src/contract/tools.snapshot.json";
	const snapshot = (...names: string[]) =>
		JSON.stringify(
			names.map((name) => ({ name, inputSchema: { type: "object" } })),
		);
	const matches = (base: string | null, head: string | null) =>
		mcpContractMatches(
			(path) => (path === PATH ? base : null),
			(path) => (path === PATH ? head : null),
		);

	it("matches a breaking change between base and head", () => {
		expect(matches(snapshot("help", "gone"), snapshot("help"))).toEqual([
			{
				rule: "mcp-breaking",
				file: PATH,
				detail: 'tool "gone": tool removed or renamed',
			},
		]);
	});

	it("ignores an additive change", () => {
		expect(matches(snapshot("help"), snapshot("help", "new"))).toEqual([]);
	});

	it("has nothing to compare when the base has no snapshot", () => {
		expect(matches(null, snapshot("help"))).toEqual([]);
	});

	it.each([
		["deleted", null, "snapshot removed"],
		["unreadable", "not json", "snapshot could not be read"],
	])("matches a %s snapshot", (_label, head, detail) => {
		expect(matches(snapshot("help"), head)).toEqual([
			{ rule: "mcp-breaking", file: PATH, detail },
		]);
	});
});

describe("factory controls rule", () => {
	it.each([
		".github/workflows/ci.yml",
		".claude/settings.json",
		".claude/hooks/deny-approval-label.sh",
		".claude/agents/reviewer.md",
		"packages/ci/src/scope-guard.ts",
		"scripts/ci-scope-guard.sh",
		"scripts/shift-loop.sh",
		"scripts/merge-pr.sh",
		"scripts/watch-dev.sh",
		"Docs/tickets/budget.json",
		"scripts/check-budget.ts",
		"budget.json",
		"Docs/budget.yml",
		"AGENTS.md",
		"CLAUDE.md",
		"REVIEW.md",
		"Docs/AUTOPILOT_MANDATE.md",
		"Docs/tickets/EXECUTOR_ROUTINE.md",
		"Docs/tickets/TICKET_SPEC.md",
		"Docs/tickets/GATE_SPEC.md",
		"turbo.json",
		"scripts/db-readiness.sh",
		"scripts/provision-lane-db.sh",
		"scripts/reap-worktree.sh",
		"scripts/test-db-names.sh",
		"scripts/hook-timing.sh",
		"packages/mcp/src/contract/snapshot.ts",
		"packages/mcp/src/contract/contract.test.ts",
		"apps/mcp-stdio/src/contract.test.ts",
		"packages/mcp/vitest.config.ts",
		"apps/mcp-stdio/vitest.config.ts",
		".gitattributes",
		"packages/core/src/db/.gitattributes",
		".gitmodules",
	])("matches %s", (path) => {
		expect(rules(deps([modified(path)]))).toEqual(["factory-controls"]);
	});

	it("matches an added symlink or submodule", () => {
		const linked = deps(
			[added("docs/link")],
			{},
			{
				linkedPaths: () => ["docs/link"],
			},
		);
		expect(rules(linked)).toEqual(["factory-controls"]);
	});

	it("passes a regenerated contract snapshot", () => {
		const path = "packages/mcp/src/contract/tools.snapshot.json";
		expect(rules(deps([modified(path)]))).toEqual([]);
	});
});

describe("package.json scripts", () => {
	const pkg = (test: string, dep: string) =>
		JSON.stringify({ scripts: { test }, devDependencies: { turbo: dep } });
	const change = (base: string, head: string, file = "package.json") =>
		rules(
			deps([modified(file)], { [file]: head }, { readBaseFile: () => base }),
		);

	it("matches a workspace package's scripts change, not its dependencies", () => {
		const file = "packages/mcp/package.json";
		expect(change(pkg("vitest run", "1"), pkg("true", "1"), file)).toEqual([
			"factory-controls",
		]);
		expect(
			change(pkg("vitest run", "1"), pkg("vitest run", "2"), file),
		).toEqual([]);
	});

	it("matches an app's scripts change", () => {
		const file = "apps/server/package.json";
		expect(change(pkg("vitest run", "1"), pkg("true", "1"), file)).toEqual([
			"factory-controls",
		]);
	});

	it("matches a scripts change", () => {
		expect(change(pkg("turbo test", "1"), pkg("true", "1"))).toEqual([
			"factory-controls",
		]);
	});

	it("passes a dependency-only change", () => {
		expect(change(pkg("turbo test", "1"), pkg("turbo test", "2"))).toEqual([]);
	});
});

describe("dead-code settings", () => {
	const BASELINE = "knip-baseline.json";
	const entry = (name: string) => ({ type: "exports", file: "a.ts", name });
	const list = (...names: string[]) => JSON.stringify(names.map(entry));

	function judge(base: string | null, head: string | null) {
		return runHumanListGuard(
			deps([modified(BASELINE)], head === null ? {} : { [BASELINE]: head }, {
				readBaseFile: () => base,
			}),
		);
	}

	it("holds a PR that adds a baseline entry, naming it", () => {
		expect(judge(list("a"), list("a", "b")).matches).toEqual([
			{
				rule: "factory-controls",
				file: BASELINE,
				detail: "1 dead-code baseline entry added",
			},
		]);
	});

	it("holds a swap that keeps the count", () => {
		expect(judge(list("a"), list("b")).ok).toBe(false);
	});

	it("passes removed and reordered entries", () => {
		expect(judge(list("a", "b", "c"), list("c", "a")).ok).toBe(true);
	});

	it("passes a deleted baseline, which the check itself fails", () => {
		expect(judge(list("a"), null).ok).toBe(true);
	});

	it("holds a baseline it can't read", () => {
		expect(judge(list("a"), "nope").ok).toBe(false);
	});

	it("holds a new baseline with entries", () => {
		expect(judge(null, list("a")).ok).toBe(false);
	});

	it.each([modified("knip.jsonc"), added("knip.jsonc")])(
		"holds a knip.jsonc change (%j)",
		(file) => {
			expect(rules(deps([file]))).toEqual(["factory-controls"]);
		},
	);
});

describe("P0 rule", () => {
	const DONE = "Docs/tickets/done/T-999-x.md";
	const QUEUE = "Docs/tickets/queue/T-999-x.md";
	const deleted = (path: string): ChangedFile => ({ path, status: "deleted" });
	const code = modified("apps/web/src/App.tsx");
	const p0 = (
		changed: ChangedFile[],
		head: Record<string, string>,
		base: Record<string, string> = {},
	) => rules(deps(changed, head, { readBaseFile: (p) => base[p] ?? null }));

	it("matches a PR shipping a P0 ticket", () => {
		expect(p0([code, added(DONE)], { [DONE]: "Priority: P0\n" })).toEqual([
			"p0-ticket",
		]);
	});

	it("matches a second P0 alongside another ticket", () => {
		const other = "Docs/tickets/done/T-001-y.md";
		expect(
			p0([code, added(other), added(DONE)], {
				[other]: "Priority: P1\n",
				[DONE]: "Priority: P0\n",
			}),
		).toEqual(["p0-ticket"]);
	});

	it("matches code with a P0 left in queue/", () => {
		expect(
			p0(
				[code, modified(QUEUE)],
				{ [QUEUE]: "Priority: P0\n" },
				{ [QUEUE]: "Priority: P0\n" },
			),
		).toEqual(["p0-ticket"]);
	});

	it.each([
		["lowered in place", [modified(QUEUE)], { [QUEUE]: "Priority: P1\n" }],
		[
			"lowered while moving",
			[deleted(QUEUE), added(DONE), code],
			{ [DONE]: "Priority: P1\n" },
		],
		["deleted", [deleted(QUEUE)], {}],
	])("matches an existing P0 %s", (_, changed, head) => {
		expect(
			p0(changed, head as Record<string, string>, {
				[QUEUE]: "Priority: P0\n",
			}),
		).toEqual(["p0-ticket"]);
	});

	it("does not match a PR that only files or edits P0 tickets", () => {
		const milestone = modified("Docs/milestones/M.md");
		expect(
			p0([added(QUEUE), milestone], { [QUEUE]: "Priority: P0\n" }),
		).toEqual([]);
		expect(
			p0(
				[modified(QUEUE)],
				{ [QUEUE]: "Priority: P0\nmore\n" },
				{ [QUEUE]: "Priority: P0\n" },
			),
		).toEqual([]);
	});

	it("ignores reports", () => {
		const report = "Docs/tickets/reports/T-999-x.md";
		expect(p0([code, added(report)], { [report]: "Priority: P0\n" })).toEqual(
			[],
		);
	});
});

describe("P0 rule, by the ticket on the base branch", () => {
	const code = modified("apps/web/src/App.tsx");
	const onBase = (content: string, path = "Docs/tickets/queue/T-999-x.md") => ({
		baseTickets: (id: string) => (id === "T-999" ? [{ path, content }] : []),
	});
	const branch = { headBranch: "feat/m-x/t-999-slug" };

	it.each([
		"Docs/tickets/queue/T-999-x.md",
		"Docs/tickets/backlog/T-999-x.md",
		"Docs/tickets/done/T-999-x.md",
	])("holds code on a P0 ticket's branch, filed at %s", (path) => {
		const result = runHumanListGuard(
			deps([code], {}, { ...branch, ...onBase("Priority: P0\n", path) }),
		);
		expect(result.matches).toEqual([
			expect.objectContaining({ rule: "p0-ticket", file: path }),
		]);
	});

	it.each(["**Priority:** P0\n", "Priority: p0\n", "Priority: urgent\n"])(
		"holds it when the ticket says %j",
		(content) => {
			expect(
				rules(deps([code], {}, { ...branch, ...onBase(content) })),
			).toEqual(["p0-ticket"]);
		},
	);

	it("finds the ticket by title when the branch doesn't name it", () => {
		const overrides = {
			headBranch: "claude/abc",
			prTitle: "T-999: thing",
			...onBase("Priority: P0\n"),
		};
		expect(rules(deps([code], {}, overrides))).toEqual(["p0-ticket"]);
	});

	it.each([
		"T-184",
		"t184",
		"t-184_x",
		"feat(T-184): x",
		"T-184 — x",
		"T-001 then T-184",
	])("finds a P0 ticket written %j in the title or branch", (name) => {
		const base = {
			baseTickets: (id: string) =>
				id === "T-184" ? [{ path: "t.md", content: "Priority: P0\n" }] : [],
		};
		for (const where of [{ prTitle: name }, { headBranch: `claude/${name}` }]) {
			expect(rules(deps([code], {}, { ...base, ...where }))).toEqual([
				"p0-ticket",
			]);
		}
	});

	it.each(["gpt-184 support", "T-1840: x", "part184"])(
		"reads no ticket in %j",
		(prTitle) => {
			const baseTickets = (id: string) =>
				id === "T-184" ? [{ path: "t.md", content: "Priority: P0\n" }] : [];
			expect(rules(deps([code], {}, { prTitle, baseTickets }))).toEqual([]);
		},
	);

	it("passes a P1 ticket, and a P0 branch that changes only docs", () => {
		expect(
			rules(deps([code], {}, { ...branch, ...onBase("Priority: P1\n") })),
		).toEqual([]);
		expect(
			rules(
				deps(
					[modified("Docs/a.md")],
					{},
					{ ...branch, ...onBase("Priority: P0\n") },
				),
			),
		).toEqual([]);
	});
});

describe("approval and scope", () => {
	const changed = [modified("AGENTS.md")];

	it("passes a clean PR", () => {
		expect(runHumanListGuard(deps([modified("apps/web/src/App.tsx")])).ok).toBe(
			true,
		);
	});

	it("is cleared by the approval label, still reporting matches", () => {
		const result = runHumanListGuard(
			deps(changed, {}, { labels: ["bug", APPROVAL_LABEL] }),
		);
		expect(result.ok).toBe(true);
		expect(result.approved).toBe(true);
		expect(result.matches).toHaveLength(1);
	});

	it("fails a labeled PR whose head moved since approval", () => {
		const result = runHumanListGuard(
			deps(changed, {}, { labels: [APPROVAL_LABEL], headSha: "newer" }),
		);
		expect(result.ok).toBe(false);
		expect(result.approvalProblem).toContain(
			"remove the label and add it again",
		);
	});

	it("fails clearly when the API can't answer", () => {
		const result = runHumanListGuard(
			deps(
				changed,
				{},
				{
					labels: [APPROVAL_LABEL],
					approvalEvidence: () => {
						throw new Error("HTTP 403");
					},
				},
			),
		);
		expect(result.ok).toBe(false);
		expect(result.approvalProblem).toContain("HTTP 403");
	});

	it("does not call the API when nothing matches", () => {
		const d = deps(
			[modified("apps/web/src/App.tsx")],
			{},
			{
				labels: [APPROVAL_LABEL],
				approvalEvidence: () => {
					throw new Error("unused");
				},
			},
		);
		expect(runHumanListGuard(d).ok).toBe(true);
	});

	it("skips PRs into main", () => {
		expect(
			runHumanListGuard(deps(changed, {}, { baseBranchName: "main" })),
		).toEqual({ ok: true, approved: false, matches: [] });
	});
});

describe("decideApproval", () => {
	const T = "2026-01-02T00:00:00Z";
	const AT_LABEL = "2026-01-02T00:00:04Z";
	const LATER = "2026-01-02T01:00:00Z";
	const REDO = "remove the label and add it again once the PR has no conflicts";
	const unlabeled = (created_at: string) => ({
		...labeled(created_at),
		event: "unlabeled",
	});
	const sync = (sha: string, at: string) =>
		run(sha, at, "human-list synchronize  #7");
	const decide = (
		labelEvents: ReturnType<typeof labeled>[],
		runs: ReturnType<typeof run>[],
	) => decideApproval("head", "7", { labelEvents, runs });

	it("passes when the labeled run is on the current head", () => {
		expect(
			decide(
				[labeled(T)],
				// Newest first, as the API returns them.
				[
					sync("head", LATER),
					run("head", AT_LABEL),
					run("old", "2026-01-01T23:00:00Z"),
				],
			),
		).toBeNull();
	});

	it("uses the latest labeled event for the approval label", () => {
		expect(
			decide(
				[
					labeled("2026-01-01T00:00:00Z"),
					unlabeled("2026-01-01T12:00:00Z"),
					labeled(T),
					labeled("2026-01-03T00:00:00Z", "bug"),
				],
				[run("head", AT_LABEL)],
			),
		).toBeNull();
	});

	it("fails when commits were pushed after approval", () => {
		expect(
			decide([labeled(T)], [sync("head", LATER), run("approved", AT_LABEL)]),
		).toContain(REDO);
	});

	it.each([
		[
			"the PR was conflicted when labeled, then pushed",
			[sync("head", AT_LABEL)],
		],
		[
			"a skip-ci head started no run",
			[sync("head", LATER), run("head", "2026-01-01T00:00:00Z")],
		],
		["the labeled run was deleted", [sync("head", LATER)]],
		[
			"only another PR on the same branch name has a labeled run",
			[run("head", AT_LABEL, `human-list labeled ${APPROVAL_LABEL} #77`)],
		],
		[
			"the run is for another label",
			[run("head", AT_LABEL, "human-list labeled bug #7")],
		],
	])("fails when %s", (_, runs) => {
		expect(decide([labeled(T)], runs)).toContain(REDO);
	});

	it("fails after a removal, even on a rerun with the label still in its payload", () => {
		expect(
			decide([labeled(T), unlabeled(LATER)], [run("head", AT_LABEL)]),
		).toContain(REDO);
		expect(decide([labeled(T), unlabeled(T)], [run("head", T)])).not.toBeNull();
	});

	it("fails without a labeled event", () => {
		expect(decide([], [run("head", T)])).toContain(REDO);
	});

	it("names its runs the way the workflow does", () => {
		const workflow = readFileSync(
			resolve(__dirname, "../../../.github/workflows/human-list.yml"),
			"utf-8",
		);
		expect(workflow).toContain(
			'run-name: "human-list ${{ github.event.action }} ${{ github.event.label.name }} #${{ github.event.pull_request.number }}"',
		);
	});
});

describe("CLI against a real git repo", () => {
	const script = resolve(__dirname, "human-list-guard.ts");
	const tsx = resolve(__dirname, "../node_modules/.bin/tsx");
	let repo = "";

	afterEach(() => rmSync(repo, { recursive: true, force: true }));

	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd: repo, stdio: "pipe" });
	const write = (path: string, content: string) => {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), content);
	};
	const commit = () => {
		git("add", "-A");
		git(
			"-c",
			"user.name=t",
			"-c",
			"user.email=t@example.test",
			"commit",
			"-qm",
			"c",
		);
	};
	// Stands in for the GitHub API: one label event, one run on APPROVED_SHA.
	const FAKE_GH = `#!/bin/sh
case "$*" in
*issues/7/events*) echo '{"event":"labeled","created_at":"2026-01-01T00:00:00Z","label":{"name":"${APPROVAL_LABEL}"}}' ;;
*human-list.yml/runs*) echo '{"head_sha":"'$APPROVED_SHA'","created_at":"2026-01-01T00:00:03Z","display_title":"human-list labeled ${APPROVAL_LABEL} #7","head_repository":{"full_name":"o/r"}}' ;;
*) exit 1 ;;
esac
`;
	const runCli = (labels: string, approvedSha = "abc") =>
		spawnSync(tsx, [script, "base", "develop"], {
			cwd: repo,
			encoding: "utf-8",
			env: {
				...process.env,
				PATH: `${join(repo, ".bin")}:${process.env.PATH}`,
				PR_LABELS: labels,
				PR_NUMBER: "7",
				HEAD_SHA: "abc",
				HEAD_REF: "feat/x",
				HEAD_REPO: "o/r",
				GITHUB_REPOSITORY: "o/r",
				APPROVED_SHA: approvedSha,
			},
		});

	it("reads changed lines whatever .gitattributes says about the file", () => {
		repo = mkdtempSync(join(tmpdir(), "human-list-"));
		git("init", "-q");
		write("apps/server/src/server.ts", "a\ntrustProxy: true,\n");
		commit();
		git("branch", "base");
		write(".gitattributes", "*.ts -diff\n");
		write("apps/server/src/server.ts", "a\n");
		commit();

		expect(runCli("[]").stderr).toContain(
			"auth-and-secrets: apps/server/src/server.ts",
		);
	}, 30_000);

	it("catches a protected file moved elsewhere and a removed tool, then clears on the label", () => {
		repo = mkdtempSync(join(tmpdir(), "human-list-"));
		git("init", "-q");
		write("packages/ci/src/x.ts", "export const x = 1;\n".repeat(5));
		write("packages/mcp/src/t.ts", 'server.registerTool("help", {}, f);\n');
		write("apps/server/src/server.ts", "a\ntrustProxy: true,\n");
		write(".bin/gh", FAKE_GH);
		chmodSync(join(repo, ".bin/gh"), 0o755);
		commit();
		git("branch", "base");
		git("mv", "packages/ci/src/x.ts", "elsewhere.ts");
		write("packages/mcp/src/t.ts", "\n");
		write("apps/server/src/server.ts", "a\n");
		commit();

		const blocked = runCli('["bug"]');
		expect(blocked.status).toBe(1);
		expect(blocked.stderr).toContain("factory-controls: packages/ci/src/x.ts");
		expect(blocked.stderr).toContain(
			'mcp-breaking: packages/mcp/src/t.ts (tool "help" removed)',
		);
		expect(blocked.stderr).toContain(
			"auth-and-secrets: apps/server/src/server.ts",
		);
		expect(runCli(`["${APPROVAL_LABEL}"]`).status).toBe(0);
		const stale = runCli(`["${APPROVAL_LABEL}"]`, "old");
		expect(stale.status).toBe(1);
		expect(stale.stderr).toContain("remove the label and add it again");
	}, 30_000);
});

describe("a shift's record PR", () => {
	const record = [
		{ path: "Docs/tickets/shift-records/2026-12-24-s.md", status: "added" },
		{ path: "Docs/tickets/backlog/T-238-x.md", status: "added" },
		{ path: "Docs/tickets/queue/T-241-x.md", status: "added" },
		{ path: "Docs/tickets/queue/T-175-x.md", status: "deleted" },
		{ path: "Docs/tickets/done/T-175-x.md", status: "added" },
		{ path: "Docs/milestones/MILESTONES_BUGS.md", status: "modified" },
	] as ChangedFile[];
	const ticket = "Priority: P1\n";

	it("is not held by the must-approve list", () => {
		const result = runHumanListGuard(
			deps(
				record,
				{},
				{
					headBranch: "chore/shift-20261225T000049Z-7e18-record",
					prTitle:
						"Night shift Dec 24: report and new tickets (T-238 to T-241)",
					readFile: () => ticket,
					readBaseFile: () => ticket,
					baseTickets: () => [{ path: "x", content: "Priority: P0\n" }],
				},
			),
		);
		expect(result).toMatchObject({ ok: true, matches: [] });
	});
});
