import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChangedFile } from "./guard-utils.js";
import {
	APPROVAL_LABEL,
	type HumanListDeps,
	destructiveSql,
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
		mcpContractBreakingChanges: () => [],
		...overrides,
	};
}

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

describe("factory controls rule", () => {
	it.each([
		".github/workflows/ci.yml",
		".claude/settings.json",
		".claude/hooks/deny-approval-label.sh",
		".claude/agents/reviewer.md",
		"packages/ci/src/scope-guard.ts",
		"scripts/ci-scope-guard.sh",
		"scripts/shift-loop.sh",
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
	])("matches %s", (path) => {
		expect(rules(deps([modified(path)]))).toEqual(["factory-controls"]);
	});
});

describe("P0 rule", () => {
	const DONE = "Docs/tickets/done/T-999-x.md";

	it("matches a PR shipping a P0 ticket", () => {
		const result = runHumanListGuard(
			deps([added(DONE)], { [DONE]: "Priority: P0\n" }),
		);
		expect(result.matches).toEqual([
			expect.objectContaining({ rule: "p0-ticket", file: DONE }),
		]);
	});

	it("does not match a PR that only files a P0 ticket", () => {
		const queued = "Docs/tickets/queue/T-999-x.md";
		expect(
			rules(deps([added(queued)], { [queued]: "Priority: P0\n" })),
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

	it("skips PRs into main", () => {
		expect(
			runHumanListGuard(deps(changed, {}, { baseBranchName: "main" })),
		).toEqual({ ok: true, approved: false, matches: [] });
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
	const run = (labels: string) =>
		spawnSync(tsx, [script, "base", "develop"], {
			cwd: repo,
			encoding: "utf-8",
			env: { ...process.env, PR_LABELS: labels },
		});

	it("catches a protected file moved elsewhere and a removed tool, then clears on the label", () => {
		repo = mkdtempSync(join(tmpdir(), "human-list-"));
		git("init", "-q");
		write("packages/ci/src/x.ts", "export const x = 1;\n".repeat(5));
		write("packages/mcp/src/t.ts", 'server.registerTool("help", {}, f);\n');
		commit();
		git("branch", "base");
		git("mv", "packages/ci/src/x.ts", "elsewhere.ts");
		write("packages/mcp/src/t.ts", "\n");
		commit();

		const blocked = run('["bug"]');
		expect(blocked.status).toBe(1);
		expect(blocked.stderr).toContain("factory-controls: packages/ci/src/x.ts");
		expect(blocked.stderr).toContain(
			'mcp-breaking: packages/mcp/src/t.ts (tool "help" removed)',
		);
		expect(run(`["${APPROVAL_LABEL}"]`).status).toBe(0);
	});
});
