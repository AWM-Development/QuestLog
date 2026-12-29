import { spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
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
		// git reports real paths, and macOS's tmpdir is a symlink.
		fixture = realpathSync(mkdtempSync(join(tmpdir(), "lane-test-")));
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
		const shared = ["questlog", "postgres", "questlog_test_core"];
		let dbs: string;

		const git = (...args: string[]) => {
			const result = spawnSync(
				"git",
				["-c", "user.name=t", "-c", "user.email=t@t", ...args],
				{ cwd: fixture, encoding: "utf8" },
			);
			expect(result.status).toBe(0);
			return result.stdout;
		};
		const addWorktree = (path: string) => {
			git("worktree", "add", "-q", "--detach", path);
			return join(fixture, path);
		};
		const databasesOf = (dir: string) => [
			laneName("questlog_test_core", dir),
			laneName("questlog_test_web", dir),
		];
		const existing = () =>
			readFileSync(dbs, "utf8").split("\n").filter(Boolean);
		const seed = (...names: string[]) =>
			writeFileSync(dbs, `${[...shared, ...names].join("\n")}\n`);

		beforeEach(() => {
			writeFileSync(join(fixture, ".gitignore"), "*\n");
			git("init", "-q");
			git("add", "-f", ".gitignore");
			git("commit", "-qm", "base");
			dbs = join(fixture, "databases");
			// A server whose databases are the lines of one file.
			stub(
				"psql",
				`echo "psql host=[\${PGHOST-}\${PGHOSTADDR-}\${PGSERVICE-}\${PGSERVICEFILE-}] $*" >> "${log}"
query="\${@: -1}"
case "$query" in
  *"FROM pg_database"*) [ -z "\${STUB_LOOKUP_FAILS:-}" ] || exit 2; cat "${dbs}" ;;
  "DROP DATABASE"*)
    name="\${query#*\\"}"; name="\${name%%\\"*}"
    [ "$name" != "\${STUB_DROP_FAILS:-}" ] || exit 1
    grep -vx "$name" "${dbs}" > "${dbs}.new"; mv "${dbs}.new" "${dbs}" ;;
esac`,
			);
		});

		const reap = (
			name: string,
			env: Record<string, string> = { CLAUDE_CODE_REMOTE: "true" },
			flags: string[] = [],
		) =>
			spawnSync("bash", ["scripts/reap-worktree.sh", name, ...flags], {
				cwd: fixture,
				encoding: "utf8",
				env: {
					PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
					...env,
				},
			});

		it("drops the lane's databases and no others", () => {
			const mine = databasesOf(addWorktree("tmp/worktrees/T-900"));
			const other = databasesOf(addWorktree("tmp/worktrees/T-901"));
			const lookalikes = [`${mine[0]}x`, `other${mine[0]}`];
			seed(...mine, ...other, ...lookalikes);

			expect(reap("T-900").status).toBe(0);

			expect(existing()).toEqual([...shared, ...other, ...lookalikes]);
		});

		it.each(["T-901/../T-900", "../worktrees/T-900", ".", "..", "", "a b"])(
			"refuses the name %j",
			(name) => {
				const mine = databasesOf(addWorktree("tmp/worktrees/T-900"));
				const other = databasesOf(addWorktree("tmp/worktrees/T-901"));
				seed(...mine, ...other);

				expect(reap(name).status).toBe(1);

				expect(existing()).toEqual([...shared, ...mine, ...other]);
				expect(existsSync(join(fixture, "tmp/worktrees/T-900"))).toBe(true);
			},
		);

		it("refuses a directory that is not a registered worktree", () => {
			const dir = join(fixture, "tmp/worktrees/stray");
			mkdirSync(dir, { recursive: true });
			seed(...databasesOf(dir));

			expect(reap("stray").status).toBe(1);

			expect(existing()).toEqual([...shared, ...databasesOf(dir)]);
		});

		it("reaps a worktree under .claude/worktrees", () => {
			const dir = addWorktree(".claude/worktrees/agent");
			seed(...databasesOf(dir));

			expect(reap("agent").status).toBe(0);

			expect(existsSync(dir)).toBe(false);
			expect(existing()).toEqual(shared);
		});

		// Logs each call; `list` is what it does about listing containers.
		const stubDocker = (list: string) =>
			stub("docker", `echo "docker $*" >> "${log}"\n${list}`);

		// Only `ps -a` sees a stopped container.
		const stoppedStack = () =>
			stubDocker(`case " $* " in *" ps -aq "*) echo abc123 ;; esac`);
		const DOWN = "docker compose -p questlog-t-900 down -v\n";
		const registered = (dir: string) =>
			git("worktree", "list", "--porcelain").includes(`worktree ${dir}\n`);

		// Reaps `dir`'s name with and without --force; both must change nothing.
		const expectRefused = (dir: string, why: string) => {
			stoppedStack();
			seed(...databasesOf(dir));

			for (const flags of [[], ["--force"]]) {
				const result = reap("T-900", undefined, flags);

				expect(result.status).toBe(1);
				expect(result.stderr).toContain(why);
			}
			expect(calls()).not.toContain(" down");
			expect(registered(dir)).toBe(true);
			expect(existing()).toEqual([...shared, ...databasesOf(dir)]);
		};

		it("tears down a stack whose database is stopped", () => {
			stoppedStack();
			addWorktree("tmp/worktrees/T-900");

			expect(reap("T-900", {}).status).toBe(0);

			expect(calls()).toContain(DOWN);
		});

		it("tears nothing down when there is no stack", () => {
			stubDocker("");
			addWorktree("tmp/worktrees/T-900");

			expect(reap("T-900", {}).status).toBe(0);

			expect(calls()).toContain("docker compose -p questlog-t-900 ps");
			expect(calls()).not.toContain(" down");
		});

		it.each([
			[
				"with a reason",
				["--reason", "still wanted"],
				"is locked: still wanted",
			],
			["without a reason", [], "is locked"],
		])("refuses a worktree locked %s", (_, reason, why) => {
			const dir = addWorktree("tmp/worktrees/T-900");
			git("worktree", "lock", ...reason, dir);

			expectRefused(dir, why);
		});

		it("refuses a locked worktree whose folder is missing", () => {
			const dir = addWorktree("tmp/worktrees/T-900");
			git("worktree", "lock", dir);
			rmSync(dir, { recursive: true });

			expectRefused(dir, "is locked");
		});

		it.each([
			["is missing", (file: string) => rmSync(file)],
			["is garbage", (file: string) => writeFileSync(file, "garbage\n")],
			[
				"names another worktree",
				(file: string) =>
					cpSync(join(fixture, "tmp/worktrees/T-901/.git"), file),
			],
			[
				"is a directory",
				(file: string) => {
					rmSync(file);
					mkdirSync(file);
				},
			],
		])("refuses a worktree whose .git file %s", (_, spoil) => {
			const dir = addWorktree("tmp/worktrees/T-900");
			addWorktree("tmp/worktrees/T-901");
			spoil(join(dir, ".git"));

			expectRefused(dir, "broken .git file");
		});

		it("keeps the stack when git cannot read the worktree's state", () => {
			stoppedStack();
			addWorktree("tmp/worktrees/T-900");
			writeFileSync(join(fixture, ".git/worktrees/T-900/index"), "garbage");

			expect(reap("T-900", {}).status).toBe(1);

			expect(calls()).not.toContain(" down");
		});

		it("keeps the stack of a worktree with uncommitted changes", () => {
			stoppedStack();
			const dir = addWorktree("tmp/worktrees/T-900");
			writeFileSync(join(dir, ".gitignore"), "changed\n");

			expect(reap("T-900", {}).status).toBe(1);

			expect(calls()).not.toContain(" down");
		});

		it("tears down the stack of a registered worktree whose folder is gone", () => {
			stoppedStack();
			const dir = addWorktree("tmp/worktrees/T-900");
			seed(...databasesOf(dir));
			rmSync(dir, { recursive: true });

			expect(reap("T-900").status).toBe(0);

			expect(calls()).toContain(DOWN);
			expect(registered(dir)).toBe(false);
			expect(existing()).toEqual(shared);
		});

		it.each([".claude/worktrees/T-900", ".claude/worktrees/t-900"])(
			"leaves a stack that %s also uses",
			(path) => {
				stoppedStack();
				const dir = addWorktree("tmp/worktrees/T-900");
				const other = addWorktree(path);
				seed(...databasesOf(dir), ...databasesOf(other));

				const result = reap("T-900");

				expect(result.status).toBe(0);
				expect(result.stdout).toContain(other);
				expect(calls()).not.toContain(" down");
				expect(registered(dir)).toBe(false);
				expect(registered(other)).toBe(true);
				expect(existing()).toEqual([...shared, ...databasesOf(other)]);
			},
		);

		const pruned = (path: string) => {
			const dir = addWorktree(path);
			rmSync(dir, { recursive: true });
			git("worktree", "prune");
			return dir;
		};
		const downs = () =>
			calls()
				.split("\n")
				.filter((call) => call.includes(" down"));

		// The project's containers, running and stopped, each started in one of
		// `folders`; "" is a container without the label.
		const listingFrom = (...folders: string[]) =>
			`case "$*" in "ps -a --filter label=com.docker.compose.project=questlog-t-900 "*com.docker.compose.project.working_dir*) printf 'dir=%s\\n' ${folders.map((folder) => `"${folder}"`).join(" ")} ;; esac`;
		const stackFrom = (...folders: string[]) =>
			stubDocker(listingFrom(...folders));

		it.each(["tmp/worktrees/T-900", ".claude/worktrees/T-900"])(
			"tears down the stack started in the pruned %s",
			(path) => {
				stackFrom(pruned(path));

				const result = reap("T-900", {});

				expect(result.status).toBe(0);
				expect(downs()).toEqual([DOWN.trimEnd()]);
				expect(result.stdout).toContain(
					"already reaped, dropped 0 leftover database(s), removed Postgres stack 'questlog-t-900'",
				);
			},
		);

		it.each([
			["another clone's folder", ["/elsewhere/tmp/worktrees/T-900"]],
			["a folder named questlog-t-900", ["/elsewhere/questlog-t-900"]],
			["no folder label", [""]],
			["another folder listed last", ["own", "/elsewhere"]],
			["another folder listed first", ["/elsewhere", "own"]],
		])("keeps a stack with %s", (_, folders) => {
			const dir = pruned("tmp/worktrees/T-900");
			stackFrom(...folders.map((folder) => (folder === "own" ? dir : folder)));

			const result = reap("T-900", {});

			expect(result.status).toBe(0);
			expect(downs()).toEqual([]);
			expect(result.stdout).toContain(
				"keeping Postgres stack 'questlog-t-900'",
			);
			expect(result.stdout).toContain(
				folders.find((folder) => folder !== "own") || "label is missing",
			);
			expect(result.stdout).not.toContain("removed");
		});

		it("says nothing was removed for a pruned worktree with no stack", () => {
			stubDocker("");
			pruned("tmp/worktrees/T-900");

			const result = reap("T-900", {});

			expect(result.status).toBe(0);
			expect(downs()).toEqual([]);
			expect(result.stdout).not.toContain("removed");
			expect(result.stdout).not.toContain("keeping");
		});

		it("fails when a pruned worktree's stack cannot be checked", () => {
			stubDocker("exit 1");
			pruned("tmp/worktrees/T-900");

			const result = reap("T-900", {});

			expect(result.status).toBe(1);
			expect(result.stdout).not.toContain("already reaped");
			expect(result.stderr).toContain("couldn't check");
			expect(downs()).toEqual([]);
		});

		it("stays quiet in a cloud session whose Docker does not answer", () => {
			stubDocker("exit 1");
			pruned("tmp/worktrees/T-900");
			seed();

			const result = reap("T-900");

			expect(result.status).toBe(0);
			expect(result.stderr).toBe("");
		});

		it("stays quiet where there is no docker", () => {
			// Only what the script runs on this path, so docker cannot be found.
			const tools = join(fixture, "tools");
			mkdirSync(tools);
			for (const tool of [
				"bash",
				"git",
				"sed",
				"grep",
				"dirname",
				"basename",
				"tr",
			]) {
				const found = spawnSync("bash", ["-c", `command -v ${tool}`], {
					encoding: "utf8",
					env: { PATH: "/usr/bin:/bin" },
				});
				symlinkSync(found.stdout.trim(), join(tools, tool));
			}
			rmSync(join(stubs, "docker"));
			pruned("tmp/worktrees/T-900");

			const result = reap("T-900", { PATH: tools });

			expect(result.status).toBe(0);
			expect(result.stderr).toBe("");
			expect(result.stdout).toContain("already reaped");
		});

		it.each(["tmp/worktrees/t-900", ".claude/worktrees/t-900"])(
			"keeps a pruned worktree's stack that %s uses",
			(path) => {
				stackFrom(pruned("tmp/worktrees/T-900"));
				const other = addWorktree(path);

				const result = reap("T-900", {});

				expect(result.status).toBe(0);
				expect(result.stdout).toContain(other);
				expect(downs()).toEqual([]);
			},
		);

		it("leaves the stack of a namesake under the other layout", () => {
			const dir = pruned("tmp/worktrees/T-900");
			stackFrom(dir);
			const gone = databasesOf(dir);
			const namesake = addWorktree(".claude/worktrees/T-900");
			seed(...gone, ...databasesOf(namesake));

			const result = reap("T-900");

			expect(result.status).toBe(0);
			expect(result.stdout).toContain(namesake);
			expect(downs()).toEqual([]);
		});

		it("fails when a pruned worktree's stack cannot be removed", () => {
			const dir = pruned("tmp/worktrees/T-900");
			stubDocker(
				`${listingFrom(dir)}\ncase " $* " in *" down "*) exit 1 ;; esac`,
			);

			const result = reap("T-900", {});

			expect(result.status).toBe(1);
			expect(result.stdout).not.toContain("already reaped");
			expect(result.stderr).toContain("left behind");
			expect(result.stderr).toContain("questlog-t-900");
		});

		it("reaps a worktree whose two .git paths are relative", () => {
			const dir = addWorktree("tmp/worktrees/T-900");
			const admin = join(fixture, ".git/worktrees/T-900");
			writeFileSync(
				join(dir, ".git"),
				"gitdir: ../../../.git/worktrees/T-900\n",
			);
			writeFileSync(
				join(admin, "gitdir"),
				"../../../tmp/worktrees/T-900/.git\n",
			);
			// Why a stand-in: Docs/implementation-notes.d/T-690.md.
			stub(
				"git",
				`real() { PATH="\${PATH#*:}" command git "$@"; }
case "$*" in
  "worktree list --porcelain")
    real "$@" | sed 's|^worktree .*tmp/worktrees/T-900$|worktree ${dir}|' ;;
  "worktree remove ${dir}") rm -rf "${dir}" "${admin}" ;;
  *) real "$@" ;;
esac`,
			);

			const result = reap("T-900", {});

			expect(result.stderr).toBe("");
			expect(result.status).toBe(0);
			expect(existsSync(dir)).toBe(false);
		});

		it("refuses an unregistered folder whose name only another case has", () => {
			addWorktree("tmp/worktrees/t-900");
			const dir = join(fixture, "tmp/worktrees/T-900");
			mkdirSync(dir, { recursive: true });
			stoppedStack();

			const result = reap("T-900", {});

			expect(result.status).toBe(1);
			expect(result.stderr).toContain("is not a registered worktree");
			expect(downs()).toEqual([]);
		});

		it("drops nothing locally, where the container goes instead", () => {
			addWorktree("tmp/worktrees/T-900");

			expect(reap("T-900", {}).status).toBe(0);

			expect(calls()).not.toContain("psql");
		});

		it("drops nothing when the worktree is kept", () => {
			const dir = addWorktree("tmp/worktrees/T-900");
			writeFileSync(join(dir, ".gitignore"), "changed\n");
			seed(...databasesOf(dir));

			expect(reap("T-900").status).toBe(1);

			expect(existing()).toEqual([...shared, ...databasesOf(dir)]);
		});

		it.each([
			["lookup", () => ({ STUB_LOOKUP_FAILS: "1" }), 2, true],
			["drop", (name: string) => ({ STUB_DROP_FAILS: name }), 1, false],
		])(
			"reports a failed %s and finishes on a rerun",
			(_, failure, left, keptWorktree) => {
				const mine = databasesOf(addWorktree("tmp/worktrees/T-900"));
				seed(...mine);

				const failed = reap("T-900", {
					CLAUDE_CODE_REMOTE: "true",
					...failure(mine[0] as string),
				});

				expect(failed.status).toBe(1);
				for (const name of mine.slice(0, left)) {
					expect(failed.stderr).toContain(name);
				}
				expect(existsSync(join(fixture, "tmp/worktrees/T-900"))).toBe(
					keptWorktree,
				);
				expect(reap("T-900").status).toBe(0);
				expect(existing()).toEqual(shared);
			},
		);

		it("finishes a gone lane without reaping its namesake", () => {
			const namesake = addWorktree(".claude/worktrees/T-900");
			const gone = databasesOf(join(fixture, "tmp/worktrees/T-900"));
			seed(...gone, ...databasesOf(namesake));

			expect(reap("T-900").status).toBe(0);

			expect(existsSync(namesake)).toBe(true);
			expect(existing()).toEqual([...shared, ...databasesOf(namesake)]);
		});

		it("talks to localhost whatever the libpq variables say", () => {
			seed(...databasesOf(addWorktree("tmp/worktrees/T-900")));

			reap("T-900", {
				CLAUDE_CODE_REMOTE: "true",
				PGHOST: "db.example.com",
				PGHOSTADDR: "203.0.113.9",
				PGSERVICE: "prod",
				PGSERVICEFILE: "/tmp/services",
			});

			expect(calls()).toContain("psql host=[] -h localhost");
			expect(calls()).not.toMatch(/host=\[[^\]]/);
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
				`echo "psql host=[\${PGHOST-}\${PGHOSTADDR-}\${PGSERVICE-}\${PGSERVICEFILE-}] $*" >> "${log}"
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
				PGHOSTADDR: "203.0.113.9",
				PGSERVICE: "prod",
			});

			expect(calls()).not.toMatch(/host=\[[^\]]/);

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
