import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { importsOf } from "./boundary-guard.js";
import type { ChangedFile } from "./guard-utils.js";
import {
	APPROVAL_LABEL,
	type HumanListDeps,
	decideApproval,
	destructiveSql,
	mcpContractMatches,
	runHumanListGuard,
} from "./human-list-guard.js";
import { gitFixture } from "./test-helpers.js";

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
		expect(result).toEqual({
			outcome: "passed",
			ok: true,
			approved: false,
			matches: [],
		});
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

describe("new files in packages/ci", () => {
	it("passes a new script and its test", () => {
		const files = ["measure.ts", "measure.test.ts"].map((name) =>
			added(`packages/ci/src/${name}`),
		);
		expect(rules(deps(files))).toEqual([]);
	});

	it("matches the guard, hook or shift script that starts using one", () => {
		for (const user of [
			"packages/ci/src/scope-guard.ts",
			".claude/hooks/shift-limits.sh",
			"scripts/start-shift.sh",
			"packages/core/src/usage-capture/shift-limits.ts",
		]) {
			const result = runHumanListGuard(
				deps([added("packages/ci/src/measure.ts"), modified(user)]),
			);
			expect(result.matches.map((m) => m.file)).toContain(user);
		}
	});

	it.each(["cloud-setup.sh", "executor-env-preflight.sh", "morning-facts.sh"])(
		"matches a new script beside a change to scripts/%s, which hooks or shifts run",
		(name) => {
			const file = added("packages/ci/src/measure.ts");
			expect(rules(deps([file, modified(`scripts/${name}`)]))).toEqual([
				"factory-controls",
			]);
		},
	);

	it("passes a new script with a new wrapper in scripts/", () => {
		const files = ["packages/ci/src/measure.ts", "scripts/measure.sh"];
		expect(rules(deps(files.map(added)))).toEqual([]);
	});

	it.each([
		["a changed file", modified("packages/ci/src/measure.ts")],
		[
			"a deleted file",
			{ path: "packages/ci/src/measure.ts", status: "deleted" } as ChangedFile,
		],
		// Each of these would be picked up without any existing file changing.
		["a config file", added("packages/ci/vitest.config.mts")],
		["a file that shadows an import", added("packages/ci/src/guard-utils.js")],
		["a folder's index", added("packages/ci/src/guard-utils/index.ts")],
	])("matches %s", (_label, file) => {
		expect(rules(deps([file]))).toEqual(["factory-controls"]);
	});
});

describe("a new script's entry in knip.jsonc", () => {
	const NEW = "packages/ci/src/measure.ts";
	const config = (entry: string[], rest: object = { ignore: ["a/**"] }) =>
		`// A comment.\n${JSON.stringify({
			...rest,
			workspaces: {
				"packages/ci": { entry },
				"packages/core": { entry: ["src/a.ts!"] },
			},
		})}`;
	const BASE = ["src/{gate,scope}-guard.ts!", "src/{merge,watch}.ts!"];
	const judge = (
		head: string | null,
		files = [added(NEW)],
		base: string | null = config(BASE),
	) =>
		rules(
			deps(
				[modified("knip.jsonc"), ...files],
				head === null ? {} : { "knip.jsonc": head },
				{ readBaseFile: (path) => (path === "knip.jsonc" ? base : null) },
			),
		);

	it.each([
		["inside braces", [BASE[0], "src/{measure,merge,watch}.ts!"]],
		["on a line of its own", [...BASE, "src/measure.ts!"]],
	])("passes one added %s", (_label, entry) => {
		expect(judge(config(entry as string[]))).toEqual([]);
	});

	it.each<[string, string | null, ChangedFile[]?]>([
		["an entry for a file the PR doesn't add", config([...BASE, "src/x.ts!"])],
		["a wildcard", config([...BASE, "src/measure*.ts!"])],
		["an entry taken away", config([BASE[0] as string, "src/measure.ts!"])],
		[
			"another setting changed",
			config([...BASE, "src/measure.ts!"], { ignore: ["a/**", "b/**"] }),
		],
		["no new entry", config(BASE)],
		[
			"a brace group of one, which knip takes literally",
			config([
				"src/{gate,scope}-guard.ts!",
				"src/{merge}.ts!",
				"src/{watch}.ts!",
				"src/measure.ts!",
			]),
		],
		// knip ends a comment only at \n, so each hides something from one of us.
		...["\r", "\u2028", "\u2029"].map((end): [string, string] => [
			`a comment ended by ${JSON.stringify(end)}`,
			`// x${end}${config([...BASE, "src/measure.ts!"])}`,
		]),
		[
			"a __proto__ key",
			config([...BASE, "src/measure.ts!"]).replace(
				'{"ignore"',
				'{"__proto__":{"a":1},"ignore"',
			),
		],
		["a changed comment", `// B.\n${config([...BASE, "src/measure.ts!"])}`],
		["a file that can't be read", "{ nope"],
		["the file deleted", null],
	])("matches %s", (_label, head) => {
		expect(judge(head)).toEqual(["factory-controls"]);
	});

	it("matches when the script itself is held", () => {
		expect(
			judge(config([...BASE, "src/measure.ts!"]), [
				added(NEW),
				modified("scripts/cloud-setup.sh"),
			]),
		).toEqual(["factory-controls", "factory-controls"]);
	});
});

describe("the contract test's list of tools without input", () => {
	const PATH = "packages/mcp/src/contract/contract.test.ts";
	const SNAPSHOT = "packages/mcp/src/contract/tools.snapshot.json";
	const EMPTY = { type: "object", properties: {} };
	const source = (names: string[], rest = "expect(1).toBe(1);") =>
		`import x from "y";\n\nconst TOOLS_WITHOUT_INPUT = [\n${names
			.map((name) => `\t"${name}",\n`)
			.join("")}];\n\n${rest}\n`;
	const snapshot = (tools: Record<string, object>) =>
		JSON.stringify(
			Object.entries(tools).map(([name, inputSchema]) => ({
				name,
				description: "",
				inputSchema,
			})),
		);
	const base: Record<string, string> = {
		[PATH]: source(["help"]),
		[SNAPSHOT]: snapshot({ help: EMPTY, old: EMPTY }),
	};
	const judge = (head: string | null, tools: Record<string, object>) =>
		rules(
			deps(
				[modified(PATH), modified(SNAPSHOT)],
				{
					...(head === null ? {} : { [PATH]: head }),
					[SNAPSHOT]: snapshot({ help: EMPTY, old: EMPTY, ...tools }),
				},
				{ readBaseFile: (path) => base[path] ?? null },
			),
		);

	it("passes when it only gains new tools that take no input", () => {
		expect(
			judge(source(["help", "list_a", "list_b"]), {
				list_a: EMPTY,
				list_b: EMPTY,
			}),
		).toEqual([]);
	});

	it.each<[string, string | null, Record<string, object>]>([
		[
			"a new tool that takes input",
			source(["help", "add_a"]),
			{ add_a: { type: "object", properties: { id: {} } } },
		],
		["a tool that isn't new", source(["help", "old"]), {}],
		["a tool the snapshot lacks", source(["help", "ghost"]), {}],
		["a tool taken off the list", source(["list_a"]), { list_a: EMPTY }],
		[
			"another change beside it",
			source(["help", "list_a"], "expect(1).toBe(2);"),
			{ list_a: EMPTY },
		],
		["a change with no new entry", `${source(["help"])}// x\n`, {}],
		["the test deleted", null, {}],
	])("matches %s", (_label, head, tools) => {
		expect(judge(head, tools)).toEqual(["factory-controls"]);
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

describe("ticket priority", () => {
	it("does not hold a PR with code that ships a P0 ticket", () => {
		const done = "Docs/tickets/done/T-999-x.md";
		const d = deps([modified("apps/web/src/App.tsx"), added(done)], {
			[done]: "Priority: P0\n",
		});
		expect(runHumanListGuard(d).matches).toEqual([]);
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

	it("says passed only when the guard is satisfied", () => {
		expect(
			runHumanListGuard(deps([modified("apps/web/src/App.tsx")])).outcome,
		).toBe("passed");
		expect(
			runHumanListGuard(deps(changed, {}, { labels: [APPROVAL_LABEL] }))
				.outcome,
		).toBe("passed");
	});

	it.each<[string, Partial<HumanListDeps>]>([
		["no label", {}],
		[
			"a label for an older commit",
			{ labels: [APPROVAL_LABEL], headSha: "newer" },
		],
		[
			"a label that started no run",
			{
				labels: [APPROVAL_LABEL],
				approvalEvidence: () => ({
					labelEvents: [labeled("2026-01-01T00:00:00Z")],
					runs: [],
				}),
			},
		],
	])("is waiting for Alex with %s", (_name, overrides) => {
		const result = runHumanListGuard(deps(changed, {}, overrides));
		expect(result.outcome).toBe("waiting");
		expect(result.ok).toBe(false);
	});

	// Thrown, so it is broken: neither passed nor waiting.
	it("is broken, with the real reason, when the approval can't be read", () => {
		const d = deps(
			changed,
			{},
			{
				labels: [APPROVAL_LABEL],
				approvalEvidence: () => {
					throw new Error("HTTP 403");
				},
			},
		);
		expect(() => runHumanListGuard(d)).toThrow(
			"Could not check which commit was approved: HTTP 403",
		);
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
		).toEqual({ outcome: "passed", ok: true, approved: false, matches: [] });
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
	const outputs = () => readFileSync(join(repo, ".bin/output"), "utf-8");
	const runCli = (
		labels: string | undefined,
		approvedSha = "abc",
		env: Record<string, string | undefined> = {},
	) =>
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
				GITHUB_OUTPUT: join(repo, ".bin/output"),
				...env,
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
		expect(outputs()).toBe(
			"outcome=waiting\noutcome=passed\noutcome=waiting\n",
		);
	}, 30_000);

	it("gives no outcome when it is broken", () => {
		repo = mkdtempSync(join(tmpdir(), "human-list-"));
		git("init", "-q");
		write("AGENTS.md", "a\n");
		write(".bin/gh", "#!/bin/sh\necho 'HTTP 403' >&2\nexit 1\n");
		chmodSync(join(repo, ".bin/gh"), 0o755);
		write(".bin/output", "");
		commit();
		git("branch", "base");
		write("AGENTS.md", "b\n");
		commit();

		const labelled = `["${APPROVAL_LABEL}"]`;
		const unreadable = runCli(labelled);
		expect(unreadable.status).not.toBe(0);
		expect(unreadable.stderr).toContain("HTTP 403");

		for (const name of [
			"HEAD_SHA",
			"PR_NUMBER",
			"HEAD_REF",
			"HEAD_REPO",
			"GITHUB_REPOSITORY",
		]) {
			const missing = runCli(labelled, "abc", { [name]: undefined });
			expect(missing.status).not.toBe(0);
			expect(missing.stderr).toContain(`${name} is not set`);
		}
		const noLabels = runCli(undefined);
		expect(noLabels.status).not.toBe(0);
		expect(noLabels.stderr).toContain("PR_LABELS is not set");

		expect(outputs()).toBe("");
	}, 60_000);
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
					readFile: () => ticket,
					readBaseFile: () => ticket,
				},
			),
		);
		expect(result).toMatchObject({ ok: true, matches: [] });
	});
});

describe("tickets on GitHub", () => {
	const PLAN = "Docs/tickets/plans/T-200.md";
	const issues = (
		changed: ChangedFile[],
		overrides: Partial<HumanListDeps> = {},
	) =>
		runHumanListGuard(
			deps(
				changed,
				{},
				{
					ticketSource: () => "issues",
					headBranch: "feat/m-pipeline/t-200-example",
					hasBasePlan: () => true,
					...overrides,
				},
			),
		);

	it("holds a ticket branch with no plan on the base", () => {
		const result = issues([modified("apps/web/src/a.ts")], {
			hasBasePlan: (id) => id !== "T-200",
		});
		expect(result.ok).toBe(false);
		expect(result.matches).toEqual([
			{
				rule: "factory-controls",
				file: PLAN,
				detail: "no plan on the base branch",
			},
		]);
	});

	it("passes a ticket branch whose plan is on the base", () => {
		expect(issues([modified("apps/web/src/a.ts")]).ok).toBe(true);
	});

	it.each([
		"apps/web/src/a.ts",
		"Docs/tickets/budget.txt",
		"Docs/tickets/plans/notes.txt",
		"README.md",
	])("holds a plan changed alongside %s", (path) => {
		const result = issues([added(PLAN), modified(path)], {
			headBranch: "chore/plans",
		});
		expect(result.matches).toContainEqual({
			rule: "factory-controls",
			file: PLAN,
			detail: "plan changed alongside code",
		});
	});

	it("does not hold a docs-only plans PR", () => {
		const result = issues(
			[added(PLAN), modified("Docs/milestones/MILESTONES_V1.md")],
			{ headBranch: "chore/plans" },
		);
		expect(result).toMatchObject({ outcome: "passed", matches: [] });
	});

	it.each(["", undefined])("fails when the head branch is %j", (headBranch) => {
		expect(() =>
			issues([modified("apps/web/src/a.ts")], { headBranch }),
		).toThrow(/HEAD_REF/);
	});

	it("needs no head branch while tickets are files", () => {
		const result = issues([modified("apps/web/src/a.ts")], {
			ticketSource: () => "files",
			headBranch: "",
		});
		expect(result.ok).toBe(true);
	});

	it("adds neither rule while tickets are files", () => {
		const result = issues([added(PLAN), modified("apps/web/src/a.ts")], {
			ticketSource: () => "files",
			hasBasePlan: () => false,
		});
		expect(result.ok).toBe(true);
	});
});

describe("human-list CLI with tickets on GitHub", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	it("takes the setting and the plan from the base branch", () => {
		repo = gitFixture();
		const budget = JSON.parse(
			readFileSync(
				resolve(__dirname, "../../../Docs/tickets/budget.json"),
				"utf-8",
			),
		);
		const source = (ticketSource: string) =>
			JSON.stringify({ ...budget, ticketSource });
		const base = repo.commit({ "Docs/tickets/budget.json": source("issues") });
		repo.commit({
			"Docs/tickets/budget.json": source("files"),
			"Docs/tickets/plans/T-200.md": "## Plan\n",
		});

		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "human-list-guard.ts"), base, "develop"],
			{
				encoding: "utf-8",
				env: {
					...process.env,
					GUARD_REPO_ROOT: repo.dir,
					HEAD_REF: "feat/m/t-200-x",
					PR_LABELS: "[]",
				},
			},
		);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("no plan on the base branch");
		expect(result.stderr).toContain("plan changed alongside code");
	}, 30_000);
});

describe("the code the guards load", () => {
	const root = resolve(__dirname, "../../..");
	const read = (path: string) => readFileSync(join(root, path), "utf-8");
	const workspaces = new Map(
		["apps", "packages"].flatMap((group) =>
			readdirSync(join(root, group))
				.map((name) => `${group}/${name}`)
				.filter((dir) => existsSync(join(root, dir, "package.json")))
				.map((dir) => {
					const manifest = JSON.parse(read(`${dir}/package.json`));
					return [manifest.name as string, { dir, manifest }] as const;
				}),
		),
	);

	/** The source file a relative or workspace import names, or null for any other. */
	function resolveImport(from: string, specifier: string): string | null {
		let path: string;
		if (specifier.startsWith(".")) {
			path = posix.join(posix.dirname(from), specifier);
		} else {
			const [name, sub] =
				specifier.match(/^((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/)?.slice(1) ?? [];
			const found = workspaces.get(name ?? "");
			if (!found) return null;
			const { exports, main } = found.manifest;
			const entry = sub
				? (exports?.[`./${sub}`] ?? exports?.["./*"]?.replace("*", sub))
				: (exports?.["."] ?? main);
			path = posix.join(found.dir, String(entry));
		}
		const file = [
			path,
			path.replace(/\.js$/, ".ts"),
			`${path}.ts`,
			`${path}/index.ts`,
		].find(
			(p) => existsSync(join(root, p)) && statSync(join(root, p)).isFile(),
		);
		if (!file) throw new Error(`${from}: can't resolve "${specifier}"`);
		return file;
	}

	it("is all on the must-approve list", () => {
		const reached = new Set(
			readdirSync(__dirname)
				.filter((name) => /(-guard|^merge-pr)\.ts$/.test(name))
				.map((name) => `packages/ci/src/${name}`),
		);
		// A Set visits what is added while it is walked.
		for (const path of reached) {
			for (const { specifier } of importsOf(path, read(path))) {
				const file = resolveImport(path, specifier);
				if (file) reached.add(file);
			}
		}

		expect(reached).toContain("packages/ci/src/merge-pr.ts");
		expect(reached).toContain("packages/core/src/usage-capture/pricing.ts");
		expect(
			[...reached].filter(
				(path) => !rules(deps([modified(path)])).includes("factory-controls"),
			),
		).toEqual([]);
	});

	it.each([
		["packages/core/src/usage-capture/budget-guard.ts", true],
		["packages/core/src/usage-capture/budget-guard.test.ts", true],
		["packages/core/src/services/board.service.ts", false],
	])("holds a change to %s: %s", (path, held) => {
		expect(rules(deps([modified(path)])).includes("factory-controls")).toBe(
			held,
		);
	});
});
