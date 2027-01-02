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

	it("does not match a test file with capitals in its path", () => {
		const path = "apps/web/src/components/WebSessionBanner.test.tsx";
		expect(rules(deps([modified(path)]))).toEqual([]);
	});

	it("matches the file beside it", () => {
		const path = "apps/web/src/components/WebSessionBanner.tsx";
		expect(rules(deps([modified(path)]))).toEqual(["auth-and-secrets"]);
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

const CODEX_CONTROLS = ["", "sample/pkg/"].flatMap((prefix) =>
	[
		".codex/config.toml",
		".codex/hooks.json",
		".codex/hooks/check.sh",
		".codex/agents/example.toml",
		".agents/skills/example/SKILL.md",
		".agents/skills/example/references/guide.md",
		"AGENTS.override.md",
	].map((path) => prefix + path),
);

describe("factory controls rule", () => {
	const held = (file: ChangedFile) => rules(deps([file]));

	it.each([
		...CODEX_CONTROLS,
		".CoDeX/other.txt",
		"sample/pkg/.Agents/Skills/example/data.txt",
		"sample/pkg/agents.OVERRIDE.md",
		...[".codex", ".agents", ".agents/skills"].flatMap((path) => [
			path,
			`sample/pkg/${path}`,
		]),
	])("waits for Alex on %s", (path) => {
		for (const status of ["added", "modified", "deleted"] as const) {
			expect.soft(runHumanListGuard(deps([{ path, status }]))).toMatchObject({
				outcome: "waiting",
				ok: false,
				matches: [{ rule: "factory-controls", file: path, detail: status }],
			});
		}
	});

	it.each([
		".github/workflows/human-list.yml",
		".github/workflows/ci.yml",
		".github/actions/checkout-guard-base/action.yml",
		".github/actions/checkout-guard-base/run-guard.sh",
		".claude/settings.json",
		".claude/hooks/deny-approval-label.sh",
		".claude/hooks/deny-direct-merge.sh",
		".claude/hooks/deny-something-new.sh",
		".claude/hooks/shift-limits.sh",
		".claude/hooks/lib/direct-merge.cjs",
		".claude/agents/reviewer.md",
		"scripts/merge-pr.sh",
		"scripts/ci-run.sh",
		"scripts/ci-human-list-guard.sh",
		"scripts/ci-human-list-status.sh",
		"scripts/start-shift.sh",
		"packages/ci/src/human-list-guard.ts",
		"packages/ci/src/merge-pr.ts",
		// Reached only by import.
		"packages/ci/src/guard-utils.ts",
		"packages/ci/src/mcp-contract.ts",
		"packages/ci/src/pr-guard.ts",
		"packages/ci/src/pr-readiness.ts",
		"packages/ci/src/pulls.ts",
		"packages/ci/src/issues.ts",
		"packages/core/src/usage-capture/shift-limits.ts",
		"Docs/tickets/budget.json",
		"REVIEW.md",
		"Docs/AUTOPILOT_MANDATE.md",
		"Docs/tickets/EXECUTOR_ROUTINE.md",
		"Docs/tickets/QUALITY_ROUTINE.md",
		"packages/mcp/src/contract/snapshot.ts",
		"packages/mcp/src/contract/contract.test.ts",
		"apps/mcp-stdio/src/contract.test.ts",
		"packages/mcp/vitest.config.ts",
		"apps/mcp-stdio/vitest.config.ts",
		".gitattributes",
		"packages/core/src/db/.gitattributes",
		".gitmodules",
		// Settings the merge and approval steps load.
		".claude/settings.local.json",
		"apps/web/.claude/settings.json",
		"apps/web/.claude/settings.local.json",
		"packages/ci/.claude/hooks/a.sh",
		".github/workflows/ui-tests.yml",
		".github/workflows/something-new.yaml",
		".github/actions/setup-repo/action.yml",
		"tsconfig.base.json",
		"packages/ci/tsconfig.json",
		".npmrc",
		"packages/ci/.npmrc",
		".pnpmfile.cjs",
		"packages/ci/.pnpmfile.mjs",
		"pnpm-workspace.yaml",
		"apps/web/pnpm-workspace.yaml",
		"package.yaml",
		"packages/new/package.json5",
		"tools/a/package.yaml",
		"tsconfig.json",
		"binding.gyp",
		"packages/core/src/x/binding.gyp",
		"packages/ci/package.json",
		".claude/agents/orchestrator.md",
		".claude/agents/new.md",
		".claude/agents/sub/implementer.md",
		"apps/web/.claude/agents/implementer.md",
		".mcp.json",
		"apps/web/.mcp.json",
		"node_modules/tsx/dist/cli.mjs",
		"packages/ci/node_modules/a.js",
	])("holds %s", (path) => {
		for (const file of [
			modified(path),
			added(path),
			{ path, status: "deleted" } as ChangedFile,
		]) {
			expect(held(file)).toEqual(["factory-controls"]);
		}
	});

	it.each([
		".codex-example/config.toml",
		"sample/pkg/lib.codex/hooks.json",
		".agents/skills-old/example/SKILL.md",
		"sample/pkg/.agents/example.md",
		"sample/pkg/my.agents/skills/example/SKILL.md",
		"AGENTS.override.md.bak",
		"sample/pkg/myAGENTS.override.md",
		"sample/pkg/AGENTS.md",
		"sample/pkg/CLAUDE.md",
		"sample/pkg/src/example.ts",
		"packages/ci/src/scope-guard.ts",
		"packages/ci/src/scope-guard.test.ts",
		"packages/ci/src/human-list-guard.test.ts",
		"packages/ci/src/measure.ts",
		"packages/ci/vitest.config.ts",
		"scripts/ci-scope-guard.sh",
		"scripts/watch-dev.sh",
		"scripts/provision-lane-db.sh",
		"scripts/measure.sh",
		".claude/commands/lineup.md",
		".claude/skills/orchestrate/SKILL.md",
		".claude/hooks/session-git-hygiene.sh",
		".github/pull_request_template.md",
		".claude/rules/a.md",
		"apps/web/.claude/rules/a.md",
		"apps/web/tsconfig.json",
		"Docs/tickets/TICKET_SPEC.md",
		"Docs/tickets/GATE_SPEC.md",
		"AGENTS.md",
		"CLAUDE.md",
		"turbo.json",
		"knip.jsonc",
		"knip-baseline.json",
		"packages/mcp/src/contract/tools.snapshot.json",
	])("releases %s", (path) => {
		expect(held(modified(path))).toEqual([]);
		expect(held(added(path))).toEqual([]);
	});

	it.each(["docs", "Scripts", "packages/CI", ".claude/Hooks"])(
		"holds a file added as %s",
		(path) => {
			expect(held(added(path))).toEqual(["factory-controls"]);
		},
	);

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
});

describe("the implementer agent", () => {
	const PATH = ".claude/agents/implementer.md";
	const agent = (frontmatter: string) => `---\n${frontmatter}\n---\n\nText.\n`;
	const judge = (content: string | null, file = modified(PATH)) =>
		rules(deps([file], content === null ? {} : { [file.path]: content }));

	it("releases it while its frontmatter names it", () => {
		const content = agent(
			"name: implementer\ndescription: Does one (1) thing, well.\ntools: Read, Bash",
		);
		expect(judge(content)).toEqual([]);
		expect(judge(content, added(PATH))).toEqual([]);
	});

	it("releases the one in this repository", () => {
		expect(
			judge(readFileSync(resolve(__dirname, "../../..", PATH), "utf-8")),
		).toEqual([]);
	});

	it.each([
		null,
		"",
		"Text.\n",
		"---\nname: implementer\n",
		agent("name: other"),
		agent("name: Implementer"),
		agent("description: a"),
		agent("name: implementer\nname: implementer"),
		agent("name: implementer\nname: other"),
		agent('name: implementer\n"name": other'),
		agent("name: implementer\n'name': other"),
		agent("name: implementer\nmodel: a\nmodel: b"),
		agent("name: implementer # other"),
		agent('name: "implementer"'),
		agent("name: implementer\n  other"),
		agent("name: implementer\nhooks:\n  Stop: []"),
		agent("name: implementer\nx: {name: other}"),
		agent("name: implementer\n<<: *a"),
		agent("name: implementer\ndescription: a: b"),
		agent("name: implementer\rname: other"),
		agent("name: implementer\u2028name: other"),
		`\ufeff${agent("name: implementer")}`,
		agent("name: implementer").replaceAll("\n", "\r\n"),
	])("holds it otherwise, case %#", (content) => {
		expect(judge(content)).toEqual(["factory-controls"]);
	});
});

describe("names in other spellings", () => {
	it.each([
		"scripts/merge-pr.\u017Fh",
		"SCRIPTS/Merge-PR.sh",
		"scripts/\uFB06art-shift.sh",
		"packages/ci/src/guard-util\u017F.ts",
		"packages/CI/package.json",
		".claude/setting\u017F.json",
		".Claude/Agents/implementer.md",
		".claude/agents/IMPLEMENTER.md",
		".github/Workflows/a.yml",
		"review.md",
		"docs/autopilot_mandate.md",
		"Docs/Tickets/Budget.json",
		"TSConfig.base.json",
		"Binding.gyp",
		".NPMRC",
		"packages/mcp/src/contract/Tools.snapshot.json",
		"packages/mcp/src/contract/Contract.test.ts",
		"Package.json",
		"apps/web/Package.json",
		"package.j\u017Fon",
	])("holds spelling %#", (path) => {
		const content = "{}";
		expect(rules(deps([added(path)], { [path]: content }))).toContain(
			"factory-controls",
		);
	});

	it.each([
		["auth-and-secrets", "apps/server/src/routes/Web-Auth.routes.ts"],
		["auth-and-secrets", "apps/server/src/lib/attempt-limiter.TEST.ts"],
		["auth-and-secrets", ".ENV"],
		["auth-and-secrets", "Deploy/env"],
		["auth-and-secrets", "Fly.prod.TOML"],
		["auth-and-secrets", "apps/server/src/Server.ts"],
		["auth-and-secrets", "apps/server/src/Trpc.ts"],
		["migrations", "packages/core/src/db/Migrations/0099_x.SQL"],
		["migrations", "packages/core/src/db/migrations/0099_X.sql"],
	])("applies the %s rule, case %#", (rule, path) => {
		expect(rules(deps([added(path)]))).toContain(rule);
	});

	it("applies the mcp-breaking rule to a tool file", () => {
		const path = "packages/MCP/src/tools/help.TEST.ts";
		const d = deps(
			[{ path, status: "deleted" }],
			{},
			{
				readBaseFile: () => 'server.registerTool("help", {}, f);',
			},
		);
		expect(rules(d)).toContain("mcp-breaking");
	});

	it.each([
		"docs/caf\u00e9.md",
		"apps/web/src/a\u200b.ts",
		'"docs/a\\tb.md"',
		'docs/a"b.md',
		"docs/a\\b.md",
	])("holds a name with unusual characters, case %#", (path) => {
		expect(rules(deps([modified(path)]))).toEqual(["factory-controls"]);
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
	const pkg = (scripts: object, dep = "1") =>
		JSON.stringify({ scripts, devDependencies: { turbo: dep } });
	const judge = (
		base: string | null,
		head: string | null,
		file = "package.json",
	) =>
		rules(
			deps(
				[base === null ? added(file) : modified(file)],
				head === null ? {} : { [file]: head },
				{ readBaseFile: () => base },
			),
		);
	const HELD = [
		"human-list-guard",
		"install",
		"prepare",
		"preinstall",
		"postinstall",
		"prepublishOnly",
		"prepreview",
		"postpreview",
		"previews",
		"pretest",
		"postbuild",
		"pnpm:devPreinstall",
	];
	const RELEASED = [
		"test",
		"typecheck",
		"lint",
		"build",
		"preview",
		"scope-guard",
		"installer",
		"db-prepare",
	];
	const FILES = [
		"package.json",
		"apps/server/package.json",
		"packages/mcp/package.json",
	];

	it.each(HELD)(
		"holds %s added, changed or removed, in any manifest",
		(name) => {
			const without = pkg({ test: "vitest run" });
			const one = pkg({ test: "vitest run", [name]: "one" });
			const two = pkg({ test: "vitest run", [name]: "two" });
			for (const file of FILES) {
				expect(judge(without, one, file)).toEqual(["factory-controls"]);
				expect(judge(one, two, file)).toEqual(["factory-controls"]);
				expect(judge(one, without, file)).toEqual(["factory-controls"]);
				expect(judge(null, one, file)).toEqual(["factory-controls"]);
				expect(judge(one, null, file)).toEqual(["factory-controls"]);
			}
		},
	);

	it.each(RELEASED)("releases %s", (name) => {
		for (const file of FILES) {
			expect(
				judge(pkg({ [name]: "one" }), pkg({ [name]: "two" }), file),
			).toEqual([]);
			expect(judge(null, pkg({ [name]: "one" }), file)).toEqual([]);
		}
	});

	it("passes a new package with only test, typecheck and lint", () => {
		const scripts = { test: "a", typecheck: "b", lint: "c" };
		expect(
			judge(null, pkg(scripts), "packages/observability/package.json"),
		).toEqual([]);
	});

	it("passes a dependency change beside held scripts that stay as they were", () => {
		expect(
			judge(
				pkg({ postinstall: "a", prepare: "b" }, "1"),
				pkg({ prepare: "b", postinstall: "a" }, "2"),
			),
		).toEqual([]);
	});

	const root = (fields: object, dep = "1") =>
		JSON.stringify({ ...fields, devDependencies: { turbo: dep } });

	it.each([
		["pnpm", { pnpm: { overrides: { a: "1" } } }],
		["packageManager", { packageManager: "pnpm@9.0.0" }],
		["resolutions", { resolutions: { a: "1" } }],
	])("holds the root's %s added, changed or removed", (key, fields) => {
		const other = root({ [key]: "other" });
		expect(judge(root({}), root(fields))).toEqual(["factory-controls"]);
		expect(judge(other, root(fields))).toEqual(["factory-controls"]);
		expect(judge(root(fields), root({}))).toEqual(["factory-controls"]);
		// Only the root's is read.
		expect(judge(root({}), root(fields), "packages/mcp/package.json")).toEqual(
			[],
		);
	});

	const CORE = "packages/core/package.json";
	const fields = (value: object) => JSON.stringify(value);

	it("holds core's tsx added, changed, removed or moved", () => {
		const none = fields({ devDependencies: {} });
		const one = fields({ devDependencies: { tsx: "1" } });
		const two = fields({ devDependencies: { tsx: "2" } });
		const moved = fields({ dependencies: { tsx: "1" } });
		for (const [base, head] of [
			[none, one],
			[one, two],
			[one, none],
			[one, moved],
		] as const) {
			expect(judge(base, head, CORE)).toEqual(["factory-controls"]);
		}
		for (const field of ["optionalDependencies", "peerDependencies"]) {
			expect(judge(none, fields({ [field]: { tsx: "1" } }), CORE)).toEqual([
				"factory-controls",
			]);
		}
	});

	it("releases core's other dependencies, and tsx elsewhere", () => {
		const core = (zod: string) =>
			fields({ devDependencies: { tsx: "1", zod } });
		expect(judge(core("1"), core("2"), CORE)).toEqual([]);
		const tsx = (tsx: string) => fields({ devDependencies: { tsx } });
		expect(judge(tsx("1"), tsx("2"), "packages/mcp/package.json")).toEqual([]);
	});

	it("holds a name added to the packages that run install scripts", () => {
		const built = (names: string[]) =>
			root({ pnpm: { onlyBuiltDependencies: names } });
		expect(judge(built(["a"]), built(["a", "b"]))).toEqual([
			"factory-controls",
		]);
	});

	it("holds any change to the guards' own package, once", () => {
		const file = "packages/ci/package.json";
		expect(judge(pkg({}, "1"), pkg({}, "2"), file)).toEqual([
			"factory-controls",
		]);
		expect(
			judge(pkg({ postinstall: "a" }), pkg({ postinstall: "b" }), file),
		).toEqual(["factory-controls"]);
	});

	it("passes an ordinary dependency edit in the root's package.json", () => {
		const fields = {
			packageManager: "pnpm@9.15.5",
			pnpm: { overrides: { a: "1" } },
		};
		expect(judge(root(fields, "1"), root(fields, "2"))).toEqual([]);
	});

	it.each([
		["the new file", pkg({}), "{ nope"],
		["a new file", null, "{ nope"],
		["the old file", "{ nope", pkg({})],
		["both", "{ nope", "{ nope"],
		["null", pkg({}), "null"],
	])("holds a manifest it can't parse: %s", (_label, base, head) => {
		expect(judge(base, head)).toEqual(["factory-controls"]);
	});
});

describe("lockfile entries", () => {
	const LOCK = "pnpm-lock.yaml";
	const SAMPLE = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

importers:

  .: {}

  packages/ci:
    dependencies:
      '@questlog/shared':
        specifier: workspace:*
        version: link:../shared
    devDependencies:
      tsx:
        specifier: ^4.0.0
        version: 4.0.0

packages:

  tsx@4.0.0:
    resolution: {integrity: sha512-abc+/w==}
    engines: {node: '>=18.0.0'}
    hasBin: true

snapshots:

  tsx@4.0.0:
    dependencies:
      esbuild: 0.1.0
`;
	const swap = (old: string, next: string, text = SAMPLE) => {
		expect(text).toContain(old);
		return text.replace(old, next);
	};
	const judge = (head: string, base: string | null = SAMPLE) =>
		runHumanListGuard(
			deps([modified(LOCK)], { [LOCK]: head }, { readBaseFile: () => base }),
		).matches;

	const RESOLUTION = "resolution: {integrity: sha512-abc+/w==}";
	const TSX = "        version: 4.0.0";
	const SNAPSHOT_DEP = "      esbuild: 0.1.0";

	it.each<[string, string, string]>([
		[
			"a registry address",
			RESOLUTION,
			"resolution: {integrity: sha512-abc+/w==, tarball: https://registry.npmjs.org/a/-/a-1.0.0.tgz}",
		],
		[
			"another address",
			RESOLUTION,
			"resolution: {tarball: https://example.test/a.tgz}",
		],
		[
			"a git resolution",
			RESOLUTION,
			"resolution: {type: git, repo: https://example.test/a.git, commit: abc}",
		],
		[
			"a directory resolution",
			RESOLUTION,
			"resolution: {directory: tools/a, type: directory}",
		],
		["a name under a package", RESOLUTION, `${RESOLUTION}\n    name: a`],
		["another package's name", TSX, "        version: is-odd@3.0.1"],
		["a name starting with a digit", TSX, "        version: 7zip-bin@5.2.0"],
		["a link under another name", TSX, "        version: link:../shared"],
		[
			"a snapshot dependency on another name",
			SNAPSHOT_DEP,
			"      esbuild: is-odd@3.0.1",
		],
		[
			"a resolution in snapshots",
			SNAPSHOT_DEP,
			`${SNAPSHOT_DEP}\n    ${RESOLUTION}`,
		],
		["an unknown section", "snapshots:", "overrides:\n  a: 1\n\nsnapshots:"],
		["a tab", "    hasBin: true", "\thasBin: true"],
		["an anchor", "  tsx@4.0.0:\n    res", "  tsx@4.0.0: &a\n    res"],
		["a quoted key", RESOLUTION, `"resolution": {tarball: a.tgz}`],
		[
			"a package field two levels down",
			`    ${RESOLUTION}\n    engines: {node: '>=18.0.0'}\n    hasBin: true`,
			"      resolution: {tarball: https://example.test/a.tgz}",
		],
		["a version quote left open", TSX, "        version: '4.0.0"],
		["a specifier quote left open", "specifier: ^4.0.0", "specifier: 'a"],
		["a brace left open", "{node: '>=18.0.0'}", "{node: a"],
		["a quote left open in braces", "{node: '>=18.0.0'}", "{a': 1, b: {', c}"],
		["an alias", "{node: '>=18.0.0'}", "*a"],
	])("holds %s", (_label, old, next) => {
		expect(judge(swap(old, next))).toEqual([
			expect.objectContaining({ rule: "factory-controls", file: LOCK }),
		]);
	});

	const DEP = "esbuild: 0.1.0";
	it.each<[string, string, string]>([
		["a dependency path with ..", DEP, "a/../b: 0.1.0"],
		["a quoted dependency path with ?", DEP, "'a/b.tgz?/../c.js': 0.1.0"],
		["a quoted dependency name with ?", DEP, "'a?b': 0.1.0"],
		["a dependency named ..", DEP, "..: 0.1.0"],
		["a dependency path under a scope", DEP, "'@a/b/c': 0.1.0"],
		["an importer dependency path", "      tsx:\n", "      a/../tsx:\n"],
		["an importer path with ..", "  packages/ci:", "  packages/../..:"],
		[
			"a package path",
			"packages:\n\n  tsx@4.0.0:",
			"packages:\n\n  a/../tsx@4.0.0:",
		],
		[
			"a package without a version",
			"packages:\n\n  tsx@4.0.0:",
			"packages:\n\n  tsx:",
		],
		[
			"a snapshot path",
			"snapshots:\n\n  tsx@4.0.0:",
			"snapshots:\n\n  'tsx@4.0.0?/../a':",
		],
		[
			"a list item path",
			DEP,
			`${DEP}\n    transitivePeerDependencies:\n      - a/../b`,
		],
		["a path in a peer suffix", DEP, "esbuild: 0.1.0(../../a)"],
		["a path after a peer's version", DEP, "esbuild: 0.1.0(a@1.0.0/../b)"],
	])("holds %s", (_label, old, next) => {
		expect(judge(swap(old, next))).toHaveLength(1);
	});

	it("releases scoped and dotted names, and nested peer suffixes", () => {
		const suffix = "1.0.0-rc.1(@types/node@20.0.0)(b.js@2.0.0(c_d@3.0.0+e))";
		const head = `${swap(
			"snapshots:",
			`  '@a-b/c.d@1.0.0-rc.1':
    resolution: {integrity: sha512-xyz=}

snapshots:`,
		)}
  '@a-b/c.d@${suffix}':
    dependencies:
      '@types/node': 20.0.0
      lodash.merge: ${suffix}
    transitivePeerDependencies:
      - '@types/node'
      - supports-color
`;
		expect(judge(head)).toEqual([]);
	});

	it("names the entry, cut short", () => {
		const odd = swap(RESOLUTION, "name: a");
		expect(judge(odd)).toEqual([
			{
				rule: "factory-controls",
				file: LOCK,
				detail: "unusual lockfile entry: packages: > tsx@4.0.0: > name: a",
			},
		]);
		const long = swap(RESOLUTION, `name: ${"a".repeat(500)}`);
		expect(judge(long)[0]?.detail).toHaveLength(
			"unusual lockfile entry: ".length + 200,
		);
	});

	it.each<[string, ChangedFile]>([
		["deleted", { path: LOCK, status: "deleted" }],
		["spelled otherwise", added("PNPM-lock.yaml")],
	])("holds the file %s", (_label, file) => {
		expect(rules(deps([file], { [file.path]: SAMPLE }))).toEqual([
			"factory-controls",
		]);
	});

	it("releases a version bump", () => {
		const bumped = SAMPLE.replaceAll("4.0.0", "4.0.1").replace("abc+", "def+");
		expect(judge(bumped)).toEqual([]);
	});

	it("releases a new package with a peer suffix", () => {
		const head = `${swap(
			"snapshots:",
			`  react-dom@19.0.0:
    resolution: {integrity: sha512-xyz=}
    peerDependencies:
      react: ^19.0.0

snapshots:`,
		)}
  react-dom@19.0.0(react@19.0.0):
    dependencies:
      react: 19.0.0(react@19.0.0)
`;
		expect(judge(head)).toEqual([]);
	});

	it("releases an odd line the base already has, but not the same one elsewhere", () => {
		const base = swap(RESOLUTION, `${RESOLUTION}\n    name: a`);
		expect(judge(base.replace("0.1.0", "0.2.0"), base)).toEqual([]);
		const copied = swap(
			"snapshots:",
			"  b@1.0.0:\n    name: a\n\nsnapshots:",
			base,
		);
		expect(judge(copied, base)).toHaveLength(1);
	});

	it("releases the one in this repository, judged as new", () => {
		const real = readFileSync(resolve(__dirname, "../../..", LOCK), "utf-8");
		expect(judge(real, null)).toEqual([]);
	});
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
	const review = "REVIEW.md";
	const changed = [modified(review)];
	const approvalPaths = [review, ...CODEX_CONTROLS];

	it("passes a clean PR", () => {
		expect(runHumanListGuard(deps([modified("apps/web/src/App.tsx")])).ok).toBe(
			true,
		);
	});

	it.each(approvalPaths)(
		"is cleared by the approval label, still reporting %s",
		(path) => {
			const result = runHumanListGuard(
				deps([modified(path)], {}, { labels: ["bug", APPROVAL_LABEL] }),
			);
			expect(result.ok).toBe(true);
			expect(result.approved).toBe(true);
			expect(result.matches).toMatchObject([
				{ rule: "factory-controls", file: path },
			]);
		},
	);

	it.each(approvalPaths)(
		"waits for fresh approval of %s after the head moves",
		(path) => {
			const result = runHumanListGuard(
				deps(
					[modified(path)],
					{},
					{ labels: [APPROVAL_LABEL], headSha: "newer" },
				),
			);
			expect(result.outcome).toBe("waiting");
			expect(result.ok).toBe(false);
			expect(result.approvalProblem).toContain(
				"remove the label and add it again",
			);
		},
	);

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

	it.each(["added", "deleted"])(
		"reports each Codex control %s by a rename",
		(status) => {
			repo = mkdtempSync(join(tmpdir(), "human-list-"));
			git("init", "-q");
			write(".bin/output", "");
			const moves = CODEX_CONTROLS.map<[string, string]>((path, i) => {
				const ordinary = `ordinary-${i}.txt`;
				return status === "added" ? [ordinary, path] : [path, ordinary];
			});
			for (const [from] of moves) write(from, `${from}\n`);
			commit();
			git("branch", "base");
			for (const [from, to] of moves) {
				mkdirSync(dirname(join(repo, to)), { recursive: true });
				git("mv", from, to);
			}
			commit();

			const blocked = runCli("[]");
			expect(blocked.status).toBe(1);
			expect(outputs()).toBe("outcome=waiting\n");
			for (const path of CODEX_CONTROLS) {
				expect(blocked.stderr).toContain(
					`factory-controls: ${path} (${status})`,
				);
			}
		},
		30_000,
	);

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
		write("scripts/merge-pr.sh", "echo 1\n".repeat(5));
		write("packages/mcp/src/t.ts", 'server.registerTool("help", {}, f);\n');
		write("apps/server/src/server.ts", "a\ntrustProxy: true,\n");
		write(".bin/gh", FAKE_GH);
		chmodSync(join(repo, ".bin/gh"), 0o755);
		commit();
		git("branch", "base");
		git("mv", "scripts/merge-pr.sh", "elsewhere.sh");
		write("packages/mcp/src/t.ts", "\n");
		write("apps/server/src/server.ts", "a\n");
		commit();

		const blocked = runCli('["bug"]');
		expect(blocked.status).toBe(1);
		expect(blocked.stderr).toContain("factory-controls: scripts/merge-pr.sh");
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
		write("REVIEW.md", "a\n");
		write(".bin/gh", "#!/bin/sh\necho 'HTTP 403' >&2\nexit 1\n");
		chmodSync(join(repo, ".bin/gh"), 0o755);
		write(".bin/output", "");
		commit();
		git("branch", "base");
		write("REVIEW.md", "b\n");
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

describe("the CLI on names git quotes or spells otherwise", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	it("holds each", () => {
		repo = gitFixture();
		const base = repo.commit({ "README.md": "a\n" });
		repo.commit({
			'.claude/agents/a"b.md': "b\n",
			"scripts/merge-pr.\u017Fh": "b\n",
		});

		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "human-list-guard.ts"), base, "develop"],
			{
				encoding: "utf-8",
				env: { ...process.env, GUARD_REPO_ROOT: repo.dir, PR_LABELS: "[]" },
			},
		);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain('.claude/agents/a\\"b.md');
		expect(result.stderr).toContain(
			"factory-controls: scripts/merge-pr.\u017Fh",
		);
	}, 30_000);
});

describe("a branch that names no ticket", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	it.each([
		["passes with ordinary code", "apps/web/src/a.ts", 0],
		["waits with a held file", "REVIEW.md", 1],
	])(
		"%s",
		(_label, path, status) => {
			repo = gitFixture();
			const base = repo.commit({ "README.md": "a\n" });
			repo.commit({ [path]: "b\n" });

			const result = spawnSync(
				resolve(__dirname, "../node_modules/.bin/tsx"),
				[resolve(__dirname, "human-list-guard.ts"), base, "develop"],
				{
					encoding: "utf-8",
					env: {
						...process.env,
						GUARD_REPO_ROOT: repo.dir,
						HEAD_REF: "fix/m-security/s-7-x",
						PR_LABELS: "[]",
					},
				},
			);

			expect(result.status).toBe(status);
		},
		30_000,
	);
});

describe("the code the merge and approval guards load", () => {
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
			["human-list-guard", "merge-pr"].map(
				(name) => `packages/ci/src/${name}.ts`,
			),
		);
		// A Set visits what is added while it is walked.
		for (const path of reached) {
			for (const { specifier } of importsOf(path, read(path))) {
				const file = resolveImport(path, specifier);
				if (file) reached.add(file);
			}
		}

		expect(reached).toContain("packages/ci/src/merge-pr.ts");
		expect(reached).toContain(
			"packages/core/src/usage-capture/shift-record.ts",
		);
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
