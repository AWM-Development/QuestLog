import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	FAKE_HOSTED_DB_URL,
	assertLocalDatabaseUrl,
	laneDbName,
	resolveLocalTestDbUrl,
	resolveWorktreePort,
	testDbUrl,
} from "./test-db-url.js";

// A cwd outside any worktree — same shape CI/the primary checkout resolve to.
const PRIMARY_CWD = "/Users/alex/Documents/Code/QuestLog";
const WORKTREE_CWD = "/Users/alex/Documents/Code/QuestLog/tmp/worktrees/T-109";
const NESTED_WORKTREE_CWD =
	"/Users/alex/Documents/Code/QuestLog/tmp/worktrees/T-109/packages/core";
const ENV_REDESIGN_CWD =
	"/Users/alex/Documents/Code/QuestLog/tmp/worktrees/env-redesign";

// These cases describe a local or CI run, even when a cloud session runs them.
beforeEach(() => {
	vi.stubEnv("CLAUDE_CODE_REMOTE", undefined);
});

describe("resolveWorktreePort", () => {
	it("returns null for a cwd outside tmp/worktrees/ (primary checkout, CI)", () => {
		expect(resolveWorktreePort(PRIMARY_CWD)).toBeNull();
	});

	it("returns a deterministic port for a cwd directly at tmp/worktrees/<name>", () => {
		// Independently verified against the bash mirror (scripts/test-db-names.sh's
		// worktree_port()) before relying on this — both sides must agree bit
		// for bit, since neither reads the other's output.
		expect(resolveWorktreePort(WORKTREE_CWD)).toBe(6427);
	});

	it("finds the worktree name regardless of how deep under it cwd is — no setup step required", () => {
		// This is the actual bug this design fixes: a `vitest run` invoked
		// directly from a package subdirectory, with no session-db-local.sh/
		// env-export script ever sourced, must still resolve the right port.
		expect(resolveWorktreePort(NESTED_WORKTREE_CWD)).toBe(
			resolveWorktreePort(WORKTREE_CWD),
		);
	});

	it("derives a different port for a different worktree name", () => {
		expect(resolveWorktreePort(ENV_REDESIGN_CWD)).toBe(6003);
		expect(resolveWorktreePort(ENV_REDESIGN_CWD)).not.toBe(
			resolveWorktreePort(WORKTREE_CWD),
		);
	});

	it("always resolves within the documented port range above the default", () => {
		const port = resolveWorktreePort(WORKTREE_CWD);
		expect(port).not.toBeNull();
		expect(port as number).toBeGreaterThan(5433);
		expect(port as number).toBeLessThanOrEqual(5433 + 1000);
	});
});

describe("testDbUrl", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("builds a local Postgres connection string on the default port outside a worktree", () => {
		vi.stubEnv("QUESTLOG_PG_PORT", undefined);

		expect(testDbUrl("questlog_test", PRIMARY_CWD)).toBe(
			"postgresql://questlog:questlog@localhost:5433/questlog_test",
		);
	});

	it("swaps in a different database name without changing host/port/credentials", () => {
		vi.stubEnv("QUESTLOG_PG_PORT", undefined);

		expect(testDbUrl("questlog_test_mcp", PRIMARY_CWD)).toBe(
			"postgresql://questlog:questlog@localhost:5433/questlog_test_mcp",
		);
	});

	it("resolves the worktree-derived port when cwd is inside tmp/worktrees/ — no env var required", () => {
		vi.stubEnv("QUESTLOG_PG_PORT", undefined);

		expect(testDbUrl("questlog_test_core", WORKTREE_CWD)).toBe(
			"postgresql://questlog:questlog@localhost:6427/questlog_test_core",
		);
	});

	it("QUESTLOG_PG_PORT, when set, overrides the worktree-derived port — a manual escape hatch, not the primary mechanism", () => {
		vi.stubEnv("QUESTLOG_PG_PORT", "5501");

		expect(testDbUrl("questlog_test", WORKTREE_CWD)).toBe(
			"postgresql://questlog:questlog@localhost:5501/questlog_test",
		);
	});

	it("falls back to the worktree-derived (or default) port when QUESTLOG_PG_PORT is not a valid number", () => {
		vi.stubEnv("QUESTLOG_PG_PORT", "not-a-port");

		expect(testDbUrl("questlog_test", PRIMARY_CWD)).toBe(
			"postgresql://questlog:questlog@localhost:5433/questlog_test",
		);
	});

	it("defaults cwd to process.cwd() when not given explicitly", () => {
		// This test file itself normally runs from inside a worktree in this
		// repo's real pipeline — assert only that the two call shapes agree,
		// not a hardcoded expectation about where *this* test happens to run.
		expect(testDbUrl("questlog_test")).toBe(
			testDbUrl("questlog_test", process.cwd()),
		);
	});
});

describe("assertLocalDatabaseUrl", () => {
	it("passes a dev-shaped connection string (localhost)", () => {
		expect(() =>
			assertLocalDatabaseUrl(testDbUrl("questlog_test", PRIMARY_CWD)),
		).not.toThrow();
	});

	it("passes a dev-shaped connection string (127.0.0.1)", () => {
		expect(() =>
			assertLocalDatabaseUrl(
				"postgresql://questlog:questlog@127.0.0.1:5433/questlog_test",
			),
		).not.toThrow();
	});

	it("refuses a prod-shaped connection string (hosted Neon branch)", () => {
		expect(() => assertLocalDatabaseUrl(FAKE_HOSTED_DB_URL)).toThrow(
			/non-local database host/,
		);
	});

	it("never leaks the password of a refused connection string in the thrown error", () => {
		try {
			assertLocalDatabaseUrl(FAKE_HOSTED_DB_URL);
			throw new Error("expected assertLocalDatabaseUrl to throw");
		} catch (error) {
			expect((error as Error).message).not.toContain("secretpw");
		}
	});
});

describe("resolveLocalTestDbUrl", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("prefers an explicit URL over process.env.DATABASE_URL", () => {
		vi.stubEnv("DATABASE_URL", testDbUrl("questlog_test", PRIMARY_CWD));

		expect(
			resolveLocalTestDbUrl(testDbUrl("questlog_test_mcp", PRIMARY_CWD)),
		).toBe(testDbUrl("questlog_test_mcp", PRIMARY_CWD));
	});

	it("falls back to process.env.DATABASE_URL when no explicit URL is given", () => {
		vi.stubEnv("DATABASE_URL", testDbUrl("questlog_test_mcp", PRIMARY_CWD));

		expect(resolveLocalTestDbUrl()).toBe(
			testDbUrl("questlog_test_mcp", PRIMARY_CWD),
		);
	});

	it("falls back to questlog_test when neither an explicit URL nor process.env.DATABASE_URL is set", () => {
		vi.stubEnv("DATABASE_URL", undefined);

		expect(resolveLocalTestDbUrl()).toBe(testDbUrl("questlog_test"));
	});

	it("still guards an explicit URL against a non-local host", () => {
		expect(() => resolveLocalTestDbUrl(FAKE_HOSTED_DB_URL)).toThrow(
			/non-local database host/,
		);
	});
});

describe("database names by environment", () => {
	beforeEach(() => {
		vi.stubEnv("QUESTLOG_PG_PORT", undefined);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	const url = (port: number, name: string) =>
		`postgresql://questlog:questlog@localhost:${port}/${name}`;

	it("local worktree: its own port, today's name", () => {
		expect(testDbUrl("questlog_test_core", WORKTREE_CWD)).toBe(
			url(6427, "questlog_test_core"),
		);
	});

	it("CI and the primary checkout: port 5433, today's name", () => {
		expect(testDbUrl("questlog_test_core", PRIMARY_CWD)).toBe(
			url(5433, "questlog_test_core"),
		);
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");
		expect(testDbUrl("questlog_test_core", PRIMARY_CWD)).toBe(
			url(5433, "questlog_test_core"),
		);
	});

	it("cloud worktree: port 5433 and a name of its own", () => {
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");

		expect(testDbUrl("questlog_test_core", WORKTREE_CWD)).toMatch(
			/@localhost:5433\/questlog_test_core_lane_[0-9a-f]{8}$/,
		);
		expect(laneDbName("questlog_test_core", NESTED_WORKTREE_CWD)).toBe(
			laneDbName("questlog_test_core", WORKTREE_CWD),
		);
		expect(laneDbName("questlog_test_core", ENV_REDESIGN_CWD)).not.toBe(
			laneDbName("questlog_test_core", WORKTREE_CWD),
		);
	});

	it("tells apart the same directory name under the two layouts", () => {
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");
		const primary = "/home/user/QuestLog";
		const names = [
			`${primary}/tmp/worktrees/x`,
			`${primary}/.claude/worktrees/x`,
			`${primary}/.claude/worktrees/a/tmp/worktrees/x`,
		].map((dir) => laneDbName("questlog_test_core", dir));

		expect(new Set(names).size).toBe(3);
	});

	it("leaves the development databases shared", () => {
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");

		expect(laneDbName("questlog", WORKTREE_CWD)).toBe("questlog");
		expect(laneDbName("questlog_observability", WORKTREE_CWD)).toBe(
			"questlog_observability",
		);
	});

	it("refuses a name Postgres would truncate", () => {
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");

		expect(() =>
			laneDbName(`questlog_test_${"x".repeat(40)}`, WORKTREE_CWD),
		).toThrow(/63/);
	});

	it("still refuses a non-local host in a cloud worktree", () => {
		vi.stubEnv("CLAUDE_CODE_REMOTE", "true");

		expect(() => resolveLocalTestDbUrl(FAKE_HOSTED_DB_URL)).toThrow(
			/non-local database host/,
		);
	});
});

// The shell side (hooks, provisioning, reaping) must name what the tests open.
describe("parity with scripts/test-db-names.sh", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	const script = fileURLToPath(
		new URL("../../../../scripts/test-db-names.sh", import.meta.url),
	);
	const shell = (command: string, args: string[], remote: string) =>
		execFileSync(
			"bash",
			["-c", `source "$0"; ${command} "$@"`, script, ...args],
			{ encoding: "utf8", env: { ...process.env, CLAUDE_CODE_REMOTE: remote } },
		).trim();
	const dirs = [
		PRIMARY_CWD,
		WORKTREE_CWD,
		NESTED_WORKTREE_CWD,
		ENV_REDESIGN_CWD,
		"/home/user/QuestLog/.claude/worktrees/a-long-agent-worktree-name-0123",
		"/home/user/QuestLog/.claude/worktrees/T-109",
		"/home/user/QuestLog/.claude/worktrees/a/tmp/worktrees/x/packages/core",
	];

	it.each(dirs)("same port for %s", (dir) => {
		expect(shell("worktree_port", [dir], "")).toBe(
			String(resolveWorktreePort(dir) ?? ""),
		);
	});

	it.each(dirs)("same names for %s, local and cloud", (dir) => {
		for (const remote of ["", "true"]) {
			vi.stubEnv("CLAUDE_CODE_REMOTE", remote);
			for (const name of [
				"questlog",
				"questlog_test_core",
				"questlog_test_server_observability",
			]) {
				expect(shell("lane_db_name", [name, dir], remote)).toBe(
					laneDbName(name, dir),
				);
			}
		}
	});
});
