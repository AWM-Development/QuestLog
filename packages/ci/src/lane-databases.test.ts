import { spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const repoRoot = resolveRepoRoot();
const NAMES = join(repoRoot, "scripts/test-db-names.sh");

const bash = (command: string, env: Record<string, string> = {}) => {
	const result = spawnSync("bash", ["-c", `source "${NAMES}"; ${command}`], {
		encoding: "utf8",
		env: {
			PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
			...env,
		},
	});
	expect(result.status).toBe(0);
	return result.stdout.trim();
};

const laneName = (name: string, dir: string) =>
	bash(`lane_db_name ${name} ${dir}`, { CLAUDE_CODE_REMOTE: "true" });

describe("the server's own observability test database", () => {
	it("is provisioned locally, remotely and in CI", () => {
		for (const list of ["TEST_DB_NAMES", "TEST_DB_NAMES_CI"]) {
			expect(bash(`printf '%s\\n' "\${${list}[@]}"`).split("\n")).toContain(
				"questlog_test_server_observability",
			);
		}
	});

	it.each([
		"questlog_test_observability",
		"questlog_test_server_observability",
		"questlog_test_server_observability_lane_0123abcd",
	])("%s gets the observability schema", (name) => {
		expect(bash(`test_db_migrate_cmd ${name}`)).toContain(
			"@questlog/observability",
		);
		expect(bash(`test_db_journal_path ${name}`)).toContain(
			"packages/observability/",
		);
		expect(bash(`test_db_template_name ${name}`)).toBe(
			"questlog_test_template_observability",
		);
	});

	it("leaves a lane's core databases on the core schema", () => {
		expect(
			bash("test_db_migrate_cmd questlog_test_server_lane_0123abcd"),
		).toContain("@questlog/server");
	});
});

describe("scripts that act on a lane's databases", () => {
	let fixture: string;
	let stubs: string;
	let log: string;

	const stub = (name: string, body: string) => {
		const path = join(stubs, name);
		writeFileSync(path, `#!/bin/bash\n${body}\n`);
		chmodSync(path, 0o755);
	};
	const calls = () => readFileSync(log, "utf8");

	beforeEach(() => {
		fixture = mkdtempSync(join(tmpdir(), "lane-test-"));
		stubs = join(fixture, "stubs");
		log = join(fixture, "calls.log");
		mkdirSync(stubs);
		writeFileSync(log, "");
		cpSync(join(repoRoot, "scripts"), join(fixture, "scripts"), {
			recursive: true,
		});
		stub("docker", "exit 0");
		stub("pnpm", `echo "pnpm $DATABASE_URL $*" >> "${log}"`);
	});

	afterEach(() => rmSync(fixture, { recursive: true, force: true }));

	describe("reap-worktree.sh", () => {
		let worktree: string;
		let mine: string[];
		let others: string[];

		beforeEach(() => {
			worktree = join(fixture, "tmp/worktrees/T-900");
			mkdirSync(worktree, { recursive: true });
			mine = [
				laneName("questlog_test_core", worktree),
				laneName("questlog_test_web", worktree),
			];
			others = [
				"questlog",
				"postgres",
				"questlog_test_core",
				"questlog_test_web",
				laneName("questlog_test_core", join(fixture, "tmp/worktrees/T-901")),
				`${mine[0]}x`,
				`other${mine[0]}`,
			];
			stub(
				"psql",
				`echo "psql $*" >> "${log}"
case "$*" in *"FROM pg_database"*) printf '%s\\n' ${[...others, ...mine].join(" ")} ;; esac`,
			);
			stub("git", 'case "$*" in *status*) echo "$STUB_DIRTY" ;; esac');
		});

		const reap = (env: Record<string, string>, name = "T-900") =>
			spawnSync("bash", ["scripts/reap-worktree.sh", name], {
				cwd: fixture,
				encoding: "utf8",
				env: {
					PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
					...env,
				},
			});
		const dropped = () =>
			[...calls().matchAll(/DROP DATABASE IF EXISTS "([^"]+)"/g)].map(
				(m) => m[1],
			);

		it("drops the lane's databases and no others", () => {
			expect(reap({ CLAUDE_CODE_REMOTE: "true" }).status).toBe(0);

			expect(dropped()).toEqual(mine);
		});

		it("drops nothing locally, where the container goes instead", () => {
			expect(reap({}).status).toBe(0);

			expect(calls()).not.toContain("psql");
		});

		it("drops nothing when the worktree is kept", () => {
			const result = reap({ CLAUDE_CODE_REMOTE: "true", STUB_DIRTY: " M a" });

			expect(result.status).toBe(1);
			expect(dropped()).toEqual([]);
		});
	});

	describe("provision-lane-db.sh", () => {
		const provision = (dir: string, env: Record<string, string>) => {
			mkdirSync(dir, { recursive: true });
			cpSync(join(fixture, "scripts"), join(dir, "scripts"), {
				recursive: true,
			});
			for (const file of [
				"packages/core/src/db/migrate.ts",
				"packages/core/src/db/migrations/meta/_journal.json",
				"packages/observability/src/db/migrations/meta/_journal.json",
			]) {
				cpSync(join(repoRoot, file), join(dir, file));
			}
			stub("git", `echo "${dir}"`);
			const entries = (pkg: string): number =>
				JSON.parse(
					readFileSync(
						join(dir, `packages/${pkg}/src/db/migrations/meta/_journal.json`),
						"utf8",
					),
				).entries.length;
			// Every database exists, and is empty until something migrates it.
			stub(
				"psql",
				`echo "psql $*" >> "${log}"
query="\${@: -1}"
db=""; prev=""
for arg in "$@"; do [ "$prev" = "-d" ] && db="$arg"; prev="$arg"; done
case "$query" in
  *__drizzle_migrations*)
    if ! grep -q "/$db " "${log}"; then echo 0
    elif [[ "$db" == *observability* ]]; then echo ${entries("observability")}
    else echo ${entries("core")}; fi ;;
  *"SELECT 1"*) echo 1 ;;
esac`,
			);
			return spawnSync("bash", ["scripts/provision-lane-db.sh"], {
				cwd: dir,
				encoding: "utf8",
				env: {
					PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
					...env,
				},
			});
		};

		it("creates and migrates the lane's own names in a cloud worktree", () => {
			const dir = join(fixture, "tmp/worktrees/T-900");

			const result = provision(dir, {
				CLAUDE_CODE_REMOTE: "true",
				QUESTLOG_PG_PORT: "7001",
			});

			expect(result.stderr).toBe("");
			expect(result.status).toBe(0);

			for (const name of [
				"questlog_test_core",
				"questlog_test_server_observability",
			]) {
				expect(calls()).toContain(
					`pnpm postgresql://questlog:questlog@localhost:7001/${laneName(name, dir)} `,
				);
			}
		});

		it("refuses to run outside a worktree", () => {
			const result = provision(join(fixture, "primary"), {
				CLAUDE_CODE_REMOTE: "true",
			});

			expect(result.status).toBe(1);
			expect(result.stderr).toContain("not a worktree");
			expect(calls()).toBe("");
		});
	});
});
