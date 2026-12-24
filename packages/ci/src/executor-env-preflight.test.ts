import { spawnSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const repoRoot = resolveRepoRoot();

const CORE_JOURNAL = "packages/core/src/db/migrations/meta/_journal.json";
const OBS_JOURNAL =
	"packages/observability/src/db/migrations/meta/_journal.json";
const journal = (count: number) =>
	JSON.stringify({
		entries: Array.from({ length: count }, (_, idx) => ({ idx })),
	});

// Answers the handful of queries db_readiness_issue and the pgvector check
// issue, steered by STUB_* env vars so one stub covers every failure class.
const PSQL_STUB = `#!/bin/bash
query="\${@: -1}"
db=""
prev=""
for arg in "$@"; do
  [ "$prev" = "-d" ] && db="$arg"
  prev="$arg"
done
case "$db" in
  *observability*) applied="\${STUB_OBS_MIGRATIONS:-2}" ;;
  *) applied="\${STUB_MIGRATIONS:-3}" ;;
esac
case "$query" in
  *"FROM pg_database"*)
    [[ "$query" == *"'\${STUB_MISSING_DB:-__none__}'"* ]] && exit 0
    echo 1 ;;
  *"FROM pg_extension"*)
    [[ "$query" == *"'\${STUB_MISSING_EXT:-__none__}'"* ]] && exit 0
    echo 1 ;;
  *"__drizzle_migrations"*) echo "$applied" ;;
  *"pg_available_extensions"*) echo "\${STUB_PGVECTOR:-0.8.5}" ;;
esac
`;

describe("scripts/executor-env-preflight.sh", () => {
	let fixture: string;
	let stubs: string;

	const write = (path: string, body: string, mode = 0o644) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, body);
		chmodSync(path, mode);
	};

	beforeEach(() => {
		fixture = mkdtempSync(join(tmpdir(), "preflight-test-"));
		stubs = join(fixture, "stubs");
		for (const f of [
			"scripts/executor-env-preflight.sh",
			"scripts/test-db-names.sh",
			"scripts/db-readiness.sh",
			"scripts/pgvector-version.sh",
			"packages/core/src/db/migrate.ts",
		]) {
			mkdirSync(dirname(join(fixture, f)), { recursive: true });
			copyFileSync(join(repoRoot, f), join(fixture, f));
		}
		write(
			join(fixture, "docker-compose.yml"),
			"image: pgvector/pgvector:0.8.5-pg16\n",
		);
		mkdirSync(join(fixture, "node_modules"));
		write(join(fixture, CORE_JOURNAL), journal(3));
		write(join(fixture, OBS_JOURNAL), journal(2));
		write(join(stubs, "pnpm"), "#!/bin/bash\necho 9.0.0\n", 0o755);
		write(
			join(stubs, "pg_isready"),
			"#!/bin/bash\nexit ${STUB_PG_EXIT:-0}\n",
			0o755,
		);
		write(join(stubs, "sudo"), '#!/bin/bash\nshift 2\nexec "$@"\n', 0o755);
		write(join(stubs, "psql"), PSQL_STUB, 0o755);
		write(join(stubs, "git"), "#!/bin/bash\nexit ${STUB_GIT_EXIT:-0}\n", 0o755);
	});

	afterEach(() => rmSync(fixture, { recursive: true, force: true }));

	// Invoked the way EXECUTOR_ROUTINE.md Step 0 does: `bash scripts/...` from
	// the checkout root, CLAUDE_PROJECT_DIR unset.
	const run = (env: Record<string, string> = {}) => {
		const result = spawnSync("bash", ["scripts/executor-env-preflight.sh"], {
			cwd: fixture,
			encoding: "utf8",
			env: {
				PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
				CLAUDE_CODE_REMOTE: "true",
				...env,
			},
		});
		return { out: result.stdout.trim(), code: result.status };
	};

	it("prints ENV_OK and exits 0 on a healthy fixture", () => {
		expect(run()).toEqual({ out: "ENV_OK", code: 0 });
	});

	it("flags missing node_modules", () => {
		rmSync(join(fixture, "node_modules"), { recursive: true });
		const { out, code } = run();
		expect(out).toMatch(/^ENV_UNHEALTHY: node_modules: /);
		expect(code).toBe(1);
	});

	it("flags an unrunnable pnpm", () => {
		write(join(stubs, "pnpm"), "#!/bin/bash\nexit 127\n", 0o755);
		const { out, code } = run();
		expect(out).toMatch(/^ENV_UNHEALTHY: node_modules: pnpm/);
		expect(code).toBe(1);
	});

	it("flags Postgres not answering", () => {
		const { out, code } = run({ STUB_PG_EXIT: "2" });
		expect(out).toMatch(/^ENV_UNHEALTHY: postgres: /);
		expect(code).toBe(1);
	});

	it("flags a missing database", () => {
		const { out, code } = run({ STUB_MISSING_DB: "questlog_test_mcp" });
		expect(out).toBe(
			"ENV_UNHEALTHY: db_migrations: database questlog_test_mcp does not exist",
		);
		expect(code).toBe(1);
	});

	describe.each([
		["core", "questlog", "STUB_MIGRATIONS", 3, CORE_JOURNAL],
		[
			"observability",
			"questlog_test_observability",
			"STUB_OBS_MIGRATIONS",
			2,
			OBS_JOURNAL,
		],
	])("against the %s journal", (_label, dbname, stubVar, total, path) => {
		it.each([
			["none", 0],
			["all but one", total - 1],
		])("flags %s of the migrations applied", (_case, applied) => {
			expect(run({ [stubVar]: String(applied) })).toEqual({
				out: `ENV_UNHEALTHY: db_migrations: database ${dbname} has ${applied} of ${total} migrations applied`,
				code: 1,
			});
		});

		it("passes with all of them applied", () => {
			expect(run({ [stubVar]: String(total) })).toEqual({
				out: "ENV_OK",
				code: 0,
			});
		});

		it("flags more applied than the journal has", () => {
			const { out, code } = run({ [stubVar]: String(total + 1) });
			expect(out).toMatch(
				new RegExp(
					`^ENV_UNHEALTHY: db_migrations: database ${dbname} has ${total + 1} migrations applied, more than the ${total} in .*${path} \\(migrated from another branch\\?\\)$`,
				),
			);
			expect(code).toBe(1);
		});

		it.each([
			["missing", null],
			["not JSON", "<<<<<<< HEAD\n"],
			["without entries", "{}"],
		])("is not ready when the journal is %s", (_case, body) => {
			// Moved aside rather than removed: the script finds nothing there.
			if (body === null) renameSync(join(fixture, path), join(fixture, "gone"));
			else write(join(fixture, path), body);
			const { out, code } = run();
			expect(out).toMatch(
				new RegExp(
					`^ENV_UNHEALTHY: db_migrations: database \\S+: cannot read migration journal .*${path}$`,
				),
			);
			expect(code).toBe(1);
		});
	});

	describe("ensure_database_provisioned", () => {
		const provision = (applied: string) => {
			const log = join(fixture, "pnpm.log");
			writeFileSync(log, "");
			write(join(stubs, "pnpm"), `#!/bin/bash\necho "$@" >> "${log}"\n`, 0o755);
			const result = spawnSync(
				"bash",
				[
					"-c",
					`set -euo pipefail
source scripts/test-db-names.sh
source scripts/db-readiness.sh
q() { psql -d "$1" -tAc "$2"; }
ensure_database_provisioned q false postgresql://stub "$TEST_DB_NAME_CORE"`,
				],
				{
					cwd: fixture,
					encoding: "utf8",
					env: {
						PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
						CLAUDE_PROJECT_DIR: fixture,
						STUB_MIGRATIONS: applied,
					},
				},
			);
			expect(result.status).toBe(0);
			return readFileSync(log, "utf8").trim();
		};

		it("migrates a database that is one behind", () => {
			expect(provision("2")).toBe("--filter @questlog/server db:migrate");
		});

		it("leaves a database that is ahead of the journal alone", () => {
			expect(provision("4")).toBe("");
		});
	});

	it("flags pgvector older than the pinned version", () => {
		const { out, code } = run({ STUB_PGVECTOR: "0.7.4" });
		expect(out).toMatch(
			/^ENV_UNHEALTHY: pgvector: installed 0\.7\.4 is older than/,
		);
		expect(code).toBe(1);
	});

	it("accepts pgvector newer than the pinned version", () => {
		expect(run({ STUB_PGVECTOR: "0.10.0" })).toEqual({
			out: "ENV_OK",
			code: 0,
		});
	});

	it("flags an unreachable git remote", () => {
		const { out, code } = run({ STUB_GIT_EXIT: "128" });
		expect(out).toMatch(/^ENV_UNHEALTHY: git_remote: /);
		expect(code).toBe(1);
	});

	it("bounds the git check with `timeout` when it is on PATH", () => {
		const log = join(fixture, "timeout.log");
		write(
			join(stubs, "timeout"),
			`#!/bin/bash\necho "$@" > "${log}"\nshift\nexec "$@"\n`,
			0o755,
		);
		expect(run()).toEqual({ out: "ENV_OK", code: 0 });
		expect(readFileSync(log, "utf8").trim()).toBe(
			"30 git ls-remote origin develop",
		);
	});

	describe("with no `timeout` on PATH", () => {
		// A mirror of the system tools minus `timeout`, so this case is the same
		// on Linux, which has it, as on stock macOS, which doesn't.
		const runWithoutTimeout = (env: Record<string, string> = {}) => {
			const tools = join(fixture, "tools");
			mkdirSync(tools);
			for (const dir of ["/bin", "/usr/bin"]) {
				for (const name of readdirSync(dir)) {
					if (name === "timeout") continue;
					try {
						symlinkSync(join(dir, name), join(tools, name));
					} catch (error) {
						// /bin and /usr/bin overlap on merged-/usr systems.
						if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
					}
				}
			}
			return run({
				PATH: `${stubs}:${dirname(process.execPath)}:${tools}`,
				...env,
			});
		};

		it("still passes a healthy fixture", () => {
			expect(runWithoutTimeout()).toEqual({ out: "ENV_OK", code: 0 });
		});

		it("still flags a failing git", () => {
			const { out, code } = runWithoutTimeout({ STUB_GIT_EXIT: "128" });
			expect(out).toMatch(/^ENV_UNHEALTHY: git_remote: /);
			expect(code).toBe(1);
		});

		const isRunning = (pid: number) => {
			try {
				process.kill(pid, 0);
				return true;
			} catch {
				return false;
			}
		};

		it("leaves no helper process behind a hung git", async () => {
			const pidFile = join(fixture, "pids");
			write(
				join(stubs, "git"),
				`#!/bin/bash\necho $$ > "${pidFile}"\nsleep 20 &\necho $! >> "${pidFile}"\nwait\n`,
				0o755,
			);
			const { out, code } = runWithoutTimeout({
				PREFLIGHT_GIT_TIMEOUT_SEC: "1",
			});
			const pids = readFileSync(pidFile, "utf8").trim().split("\n").map(Number);
			try {
				expect(out).toMatch(/^ENV_UNHEALTHY: git_remote: /);
				expect(code).toBe(1);
				expect(pids).toHaveLength(2);
				await vi.waitFor(() => expect(pids.filter(isRunning)).toEqual([]), {
					timeout: 2_000,
				});
			} finally {
				for (const pid of pids.filter(isRunning)) process.kill(pid, "SIGKILL");
			}
		}, 30_000);

		it("gives up on a hung git after the limit", () => {
			write(join(stubs, "git"), "#!/bin/bash\nexec sleep 20\n", 0o755);
			const started = Date.now();
			const { out, code } = runWithoutTimeout({
				PREFLIGHT_GIT_TIMEOUT_SEC: "1",
			});
			expect(out).toMatch(/^ENV_UNHEALTHY: git_remote: /);
			expect(code).toBe(1);
			// At least the limit: git really ran and was waited on.
			expect(Date.now() - started).toBeGreaterThanOrEqual(1_000);
			expect(Date.now() - started).toBeLessThan(10_000);
		}, 30_000);
	});

	it("flags a missing extension", () => {
		const { out, code } = run({ STUB_MISSING_EXT: "pg_trgm" });
		expect(out).toBe(
			"ENV_UNHEALTHY: db_migrations: extension pg_trgm missing on database questlog",
		);
		expect(code).toBe(1);
	});

	it("flags a pgvector pin it cannot read", () => {
		write(
			join(fixture, "docker-compose.yml"),
			"image: pgvector/pgvector:pg16\n",
		);
		const { out, code } = run();
		expect(out).toMatch(
			/^ENV_UNHEALTHY: pgvector: could not read the pinned version/,
		);
		expect(code).toBe(1);
	});

	describe("in a local worktree", () => {
		// The script picks this branch, and its port, from the checkout's path.
		const runInWorktree = (env: Record<string, string> = {}) => {
			const worktree = join(fixture, "tmp/worktrees/demo");
			for (const entry of [
				"scripts",
				"packages",
				"docker-compose.yml",
				"node_modules",
			]) {
				cpSync(join(fixture, entry), join(worktree, entry), {
					recursive: true,
				});
			}
			write(join(stubs, "sudo"), "#!/bin/bash\nexit 1\n", 0o755);
			return run({
				CLAUDE_CODE_REMOTE: "",
				CLAUDE_PROJECT_DIR: worktree,
				...env,
			});
		};

		it("checks the worktree's own Postgres port, without sudo", () => {
			const { out, code } = runInWorktree({ STUB_PG_EXIT: "2" });
			expect(out).toMatch(
				/^ENV_UNHEALTHY: postgres: no answer on localhost:\d{4}$/,
			);
			expect(out).not.toContain(":5433");
			expect(code).toBe(1);
		});

		it("checks the test databases only, not the dev database", () => {
			expect(runInWorktree({ STUB_MISSING_DB: "questlog" })).toEqual({
				out: "ENV_OK",
				code: 0,
			});
		});

		it("flags a missing test database", () => {
			const { out } = runInWorktree({ STUB_MISSING_DB: "questlog_test_mcp" });
			expect(out).toBe(
				"ENV_UNHEALTHY: db_migrations: database questlog_test_mcp does not exist",
			);
		});
	});

	describe("in a cloud worktree", () => {
		const runInWorktree = (missing: (suffix: string) => string) => {
			const worktree = join(fixture, "tmp/worktrees/demo");
			for (const entry of [
				"scripts",
				"packages",
				"docker-compose.yml",
				"node_modules",
			]) {
				cpSync(join(fixture, entry), join(worktree, entry), {
					recursive: true,
				});
			}
			const { stdout } = spawnSync(
				"bash",
				["-c", 'source scripts/test-db-names.sh; lane_suffix "$0"', worktree],
				{
					cwd: fixture,
					encoding: "utf8",
					env: {
						PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
						CLAUDE_CODE_REMOTE: "true",
					},
				},
			);
			expect(stdout).toMatch(/^_lane_[0-9a-f]{8}$/);
			return run({
				CLAUDE_PROJECT_DIR: worktree,
				STUB_MISSING_DB: missing(stdout),
			});
		};

		it("checks the lane's own test databases", () => {
			expect(
				runInWorktree((suffix) => `questlog_test_mcp${suffix}`).out,
			).toMatch(
				/^ENV_UNHEALTHY: db_migrations: database questlog_test_mcp_lane_\w{8} does not exist$/,
			);
		});

		it("does not need the shared test databases", () => {
			expect(runInWorktree(() => "questlog_test_mcp").out).toBe("ENV_OK");
		});
	});

	it("flags free disk below the floor", () => {
		const { out, code } = run({ PREFLIGHT_MIN_FREE_MB: "999999999" });
		expect(out).toMatch(/^ENV_UNHEALTHY: disk: /);
		expect(code).toBe(1);
	});

	it("defers database checks outside remote/worktree contexts", () => {
		const { out, code } = run({ CLAUDE_CODE_REMOTE: "", STUB_PG_EXIT: "2" });
		expect(out).toBe("ENV_OK");
		expect(code).toBe(0);
	});
});

describe("test_db_journal_path", () => {
	it.each([
		["TEST_DB_NAME_DEV", CORE_JOURNAL],
		["TEST_DB_NAME_CORE", CORE_JOURNAL],
		["TEST_DB_NAME_SERVER", CORE_JOURNAL],
		["TEST_DB_NAME_MCP", CORE_JOURNAL],
		["TEST_DB_NAME_OBSERVABILITY", OBS_JOURNAL],
		["TEST_DB_NAME_SERVER_OBSERVABILITY", OBS_JOURNAL],
	])("maps $%s to a journal that exists", (name, expected) => {
		const { stdout } = spawnSync(
			"bash",
			[
				"-c",
				`source scripts/test-db-names.sh; test_db_journal_path "$${name}"`,
			],
			{ cwd: repoRoot, encoding: "utf8" },
		);
		expect(stdout.trim()).toBe(expected);
		const { entries } = JSON.parse(
			readFileSync(join(repoRoot, expected), "utf8"),
		);
		expect(entries.length).toBeGreaterThan(0);
	});
});

describe("scripts/hook-timing.sh", () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "hook-timing-test-"));
	});
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	// /bin/bash on purpose: macOS's 3.2 reports 0 to an EXIT trap after several
	// fatal errors.
	const hook = (body: string) =>
		spawnSync(
			"/bin/bash",
			[
				"-c",
				`set -euo pipefail; source "${join(repoRoot, "scripts/hook-timing.sh")}"; hook_timing_install demo.sh; ${body}`,
			],
			{ encoding: "utf8" },
		);

	it.each([
		["an early", "echo working; hook_exit_ok; echo unreachable"],
		["a final", "echo working\nhook_exit_ok"],
	])("prints the timing line last on %s hook_exit_ok", (_label, body) => {
		const r = hook(body);
		expect(r.status).toBe(0);
		expect(r.stdout.trim().split("\n")).toEqual([
			"working",
			expect.stringMatching(/^demo\.sh: completed in [0-9]+s$/),
		]);
	});

	const expectFailure = (body: string) => {
		const r = hook(body);
		expect(r.status).not.toBe(0);
		expect(r.stdout).not.toMatch(/completed in/);
		return r;
	};

	it("fails on an unbound variable", () => {
		expectFailure('echo "$never_set"; hook_exit_ok');
	});

	it("fails on a missing sourced file", () => {
		expectFailure(`source "${join(dir, "absent.sh")}"; hook_exit_ok`);
	});

	it("fails on a syntax error in a sourced file", () => {
		const broken = join(dir, "broken.sh");
		writeFileSync(broken, "if then\n");
		expectFailure(`source "${broken}"; hook_exit_ok`);
	});

	it("keeps the code of a failing exit", () => {
		expect(expectFailure("exit 3").status).toBe(3);
	});

	it("does not report completion when killed by a signal", () => {
		expectFailure("kill -TERM $$; sleep 1; hook_exit_ok");
	});

	it("fails a script that stops without marking success", () => {
		expectFailure("exit 0");
	});
});

describe("SessionStart hooks", () => {
	const settings = JSON.parse(
		readFileSync(join(repoRoot, ".claude/settings.json"), "utf8"),
	) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } };
	const hooks = settings.hooks.SessionStart.flatMap((entry) => entry.hooks).map(
		({ command }) => command.replace("$CLAUDE_PROJECT_DIR/", ""),
	);

	it("lists the hooks this checks", () => {
		expect(hooks.length).toBeGreaterThanOrEqual(3);
	});

	it.each(hooks)("%s installs the timing and marks every success", (path) => {
		const lines = readFileSync(join(repoRoot, path), "utf8")
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("#"));
		expect(lines).toContain(`hook_timing_install ${basename(path)}`);
		expect(lines.filter((line) => /\bexit 0\b/.test(line))).toEqual([]);
		expect(lines.at(-1)).toBe("hook_exit_ok");
	});
});
