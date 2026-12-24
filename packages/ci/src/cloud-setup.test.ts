import { spawnSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	existsSync,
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
const SHA = "159b79aaad5983fb7459c1e3df2897fbb2d11788";
const compose = (version = "0.8.5") =>
	`# pgvector-commit: ${SHA}\nimage: pgvector/pgvector:${version}-pg16\n`;

// Every installer stub appends its name and arguments to $STUB_CALLS.
const record = 'echo "$(basename "$0") $*" >>"$STUB_CALLS"\n';
// Fails if a second apt user starts while one is running.
const aptLock =
	'mkdir "$STUB_DIR/apt.lock" || { echo "apt lock held" >&2; exit 100; }\n' +
	"trap 'rmdir \"$STUB_DIR/apt.lock\"' EXIT\n";
// Marks itself started, then waits for the other side, so the test can only
// pass when both are running at once.
const meet = (me: string, other: string) =>
	`if [ -n "\${STUB_RENDEZVOUS:-}" ]; then
  : >"$STUB_DIR/${me}.started"
  for _ in $(seq 1 100); do [ -f "$STUB_DIR/${other}.started" ] && break; sleep 0.1; done
  [ -f "$STUB_DIR/${other}.started" ] || { echo "${other} never started" >&2; exit 9; }
fi
`;

const STUBS: Record<string, string> = {
	dpkg: "",
	"dpkg-query":
		'[ -f "$STUB_DIR/pkg-${@: -1}" ] && echo "install ok installed"\n',
	"apt-get": `${record}${aptLock}[ "\${STUB_APT_EXIT:-0}" = 0 ] || { echo "E: unable to locate package"; exit "$STUB_APT_EXIT"; }
if [ "$1" = install ]; then
  for arg in "$@"; do : >"$STUB_DIR/pkg-$arg" 2>/dev/null || true; done
fi
`,
	git: `${record}[ "$3" = rev-parse ] && { echo "\${STUB_HEAD:-${SHA}}"; exit 0; }
${meet("pgvector", "playwright")}[ "\${STUB_GIT_EXIT:-0}" = 0 ] || { echo "fatal: could not read from remote"; exit "$STUB_GIT_EXIT"; }
mkdir -p "\${@: -1}"
`,
	make: `${record}if [ "\${@: -1}" = install ]; then : >"$CLOUD_SETUP_PG_SHAREDIR/extension/vector--0.8.5.sql"; fi
`,
	nproc: "echo 2\n",
	npx: `${record}${aptLock}${meet("playwright", "pgvector")}[ "\${STUB_NPX_EXIT:-0}" = 0 ] || { echo "Error: Download failed: 403"; exit "$STUB_NPX_EXIT"; }
`,
};

let fixture: string;
let stubs: string;
let calls: string;

const write = (path: string, body: string, mode = 0o644) => {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, body);
	chmodSync(path, mode);
};
const copy = (...files: string[]) => {
	for (const f of files) {
		mkdirSync(dirname(join(fixture, f)), { recursive: true });
		copyFileSync(join(repoRoot, f), join(fixture, f));
	}
};
const addStubs = (bodies: Record<string, string>) => {
	for (const [name, body] of Object.entries(bodies)) {
		write(join(stubs, name), `#!/bin/bash\n${body}`, 0o755);
	}
};
const recorded = () =>
	existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];

beforeEach(() => {
	fixture = mkdtempSync(join(tmpdir(), "cloud-setup-test-"));
	stubs = join(fixture, "stubs");
	calls = join(fixture, "calls");
	mkdirSync(stubs);
});
afterEach(() => rmSync(fixture, { recursive: true, force: true }));

describe("scripts/cloud-setup.sh", () => {
	const lockfile = (body: string) =>
		write(join(fixture, "pnpm-lock.yaml"), `packages:\n\n${body}`);
	const withPlaywright = () =>
		lockfile("  playwright-core@1.66.1:\n\n  playwright@1.66.1:\n");

	beforeEach(() => {
		copy("scripts/cloud-setup.sh", "scripts/pgvector-version.sh");
		write(join(fixture, "docker-compose.yml"), compose());
		lockfile("  vitest@3.0.9:\n");
		mkdirSync(join(fixture, "pg/extension"), { recursive: true });
		addStubs(STUBS);
	});

	const run = (args: string[] = [], env: Record<string, string> = {}) => {
		const result = spawnSync(
			"/bin/bash",
			[join(fixture, "scripts/cloud-setup.sh"), ...args],
			{
				// Not the checkout: the setup step's working directory is unknown.
				cwd: tmpdir(),
				encoding: "utf8",
				env: {
					PATH: `${stubs}:/usr/bin:/bin`,
					STUB_DIR: stubs,
					STUB_CALLS: calls,
					CLOUD_SETUP_PG_SHAREDIR: join(fixture, "pg"),
					CLOUD_SETUP_STATE_DIR: join(fixture, "state"),
					CLOUD_SETUP_LOG_DIR: join(fixture, "logs"),
					...env,
				},
			},
		);
		return { out: result.stdout + result.stderr, code: result.status };
	};

	it("installs what is missing and prints each part's seconds and the total", () => {
		withPlaywright();
		const { out, code } = run();
		expect(code, out).toBe(0);
		for (const part of ["apt", "pgvector", "playwright"]) {
			expect(out).toMatch(
				new RegExp(`cloud-setup: ${part}: installed in \\d+s`),
			);
		}
		expect(out).toMatch(/cloud-setup: total \d+s/);
		expect(recorded()).toContain(
			"apt-get install -y -qq build-essential postgresql-server-dev-16 git",
		);
		expect(recorded()).toContain(
			"npx -y playwright@1.66.1 install --with-deps chromium",
		);
		expect(recorded().join("\n")).toContain("--branch v0.8.5");
		expect(existsSync(join(fixture, "logs/pgvector.log"))).toBe(true);
	});

	it("takes the pgvector version from docker-compose.yml", () => {
		write(join(fixture, "docker-compose.yml"), compose("0.9.1"));
		run();
		expect(recorded().join("\n")).toContain("--branch v0.9.1");
	});

	it("does not build a tag that no longer points at the pinned commit", () => {
		const { out, code } = run([], { STUB_HEAD: "0".repeat(40) });
		expect(code).toBe(1);
		expect(out).toContain(`expected ${SHA}`);
		expect(out).toContain("cloud-setup: failed: pgvector");
		expect(recorded().join("\n")).not.toMatch(/^make /m);
	});

	it("does not build pgvector without a pinned commit", () => {
		write(
			join(fixture, "docker-compose.yml"),
			"image: pgvector/pgvector:0.8.5-pg16\n",
		);
		const { out, code } = run();
		expect(code).toBe(1);
		expect(out).toContain("pgvector-commit");
		expect(recorded().join("\n")).not.toMatch(/^(git|make) /m);
	});

	it("pins the commit beside the version in the real docker-compose.yml", () => {
		expect(
			readFileSync(join(repoRoot, "docker-compose.yml"), "utf8"),
		).toContain(`# pgvector-commit: ${SHA}\n`);
	});

	const stampPath = () => join(fixture, "state/setup-stamp");
	const status = (installed = "") => run(["--status", installed]).out.trim();

	it("--setup stamps when it ran and how long it took", () => {
		const { out, code } = run(["--setup"]);
		expect(code, out).toBe(0);
		expect(status()).toMatch(
			/^cloud-setup: ran at setup at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \(0 minutes ago\), \d+s$/,
		);
	});

	it("prints the stamped setup time and its age", () => {
		const then = Math.floor(Date.now() / 1000) - 14 * 60;
		write(stampPath(), `${then} 2026-12-24T10:00:00Z 52 -\n`);
		expect(status()).toBe(
			"cloud-setup: ran at setup at 2026-12-24T10:00:00Z (14 minutes ago), 52s",
		);
		expect(status("installed now in 9s")).toMatch(
			/, 52s; installed now in 9s$/,
		);
	});

	it("keeps a failed setup visible", () => {
		withPlaywright();
		expect(run(["--setup"], { STUB_NPX_EXIT: "1" }).code).toBe(1);
		expect(status()).toMatch(/\d+s, FAILED: playwright$/);
	});

	it("says it was not cached when there is no stamp", () => {
		// A run from the hook leaves no stamp.
		run();
		expect(existsSync(stampPath())).toBe(false);
		expect(status("installed now in 52s")).toBe(
			"cloud-setup: not cached, installed now in 52s",
		);
		expect(status()).toBe("cloud-setup: not cached, nothing to install");
	});

	it("skips Playwright until the lockfile has it", () => {
		const { out, code } = run();
		expect(code, out).toBe(0);
		expect(out).toMatch(/cloud-setup: playwright: skipped.*pnpm-lock\.yaml/);
		expect(recorded().join("\n")).not.toContain("npx");
	});

	it("runs pgvector and Playwright at the same time, with one apt user", () => {
		withPlaywright();
		const { out, code } = run([], { STUB_RENDEZVOUS: "1" });
		expect(code, out).toBe(0);
	});

	it("installs nothing on a second run", () => {
		withPlaywright();
		expect(run().code).toBe(0);
		rmSync(calls);
		const { out, code } = run();
		expect(code, out).toBe(0);
		expect(recorded()).toEqual([]);
		for (const part of ["apt", "pgvector", "playwright"]) {
			expect(out).toContain(`cloud-setup: ${part}: already installed`);
		}
		expect(out).toMatch(/cloud-setup: total \d+s/);
	});

	it("names a failed part, shows the end of its log and exits non-zero", () => {
		withPlaywright();
		const { out, code } = run([], { STUB_GIT_EXIT: "128" });
		expect(code).toBe(1);
		expect(out).toMatch(/cloud-setup: pgvector: FAILED after \d+s/);
		expect(out).toContain("fatal: could not read from remote");
		expect(out).toContain("cloud-setup: failed: pgvector");
		// The other part still finishes.
		expect(out).toMatch(/cloud-setup: playwright: installed in \d+s/);
	});

	it("does not build pgvector when the apt packages fail", () => {
		const { out, code } = run([], { STUB_APT_EXIT: "100" });
		expect(code).toBe(1);
		expect(out).toContain("E: unable to locate package");
		expect(out).toMatch(/cloud-setup: pgvector: not run/);
		expect(out).toContain("cloud-setup: failed: apt pgvector");
		expect(recorded().join("\n")).not.toContain("git clone");
	});

	it("retries Playwright after a failed download", () => {
		withPlaywright();
		expect(run([], { STUB_NPX_EXIT: "1" }).code).toBe(1);
		rmSync(calls);
		expect(run().code).toBe(0);
		expect(recorded()).toEqual([
			"npx -y playwright@1.66.1 install --with-deps chromium",
		]);
	});

	it("--check reports whether anything is missing, without installing", () => {
		withPlaywright();
		expect(run(["--check"]).code).toBe(1);
		expect(recorded()).toEqual([]);
		run([], { STUB_NPX_EXIT: "1" });
		expect(run(["--check", "database"]).code).toBe(0);
		expect(run(["--check"]).code).toBe(1);
		run();
		expect(run(["--check"]).code).toBe(0);
	});

	it("fails when docker-compose.yml has no readable pgvector pin", () => {
		write(
			join(fixture, "docker-compose.yml"),
			"image: pgvector/pgvector:pg16\n",
		);
		const { out, code } = run();
		expect(code).toBe(1);
		expect(out).toContain("docker-compose.yml");
		expect(recorded()).toEqual([]);
	});
});

describe("session-db-remote.sh and the setup script", () => {
	const PSQL = `query="\${@: -1}"
case "$query" in
  *"FROM pg_database"*|*"FROM pg_extension WHERE extname='vector'"*|*"FROM pg_extension"*|*"FROM pg_roles"*) echo 1 ;;
  *"__drizzle_migrations"*) echo 1 ;;
esac
`;
	// Stands in for cloud-setup.sh: STUB_CHECK, STUB_DB_CHECK and STUB_INSTALL
	// are its exit codes.
	const SETUP = `#!/bin/bash
echo "setup $*" >>"$STUB_CALLS"
case "$*" in
  --status*) echo "cloud-setup: status [$2]" ;;
  --check) exit "\${STUB_CHECK:-0}" ;;
  "--check database") exit "\${STUB_DB_CHECK:-0}" ;;
  *) exit "\${STUB_INSTALL:-0}" ;;
esac
`;

	beforeEach(() => {
		copy(
			".claude/hooks/session-db-remote.sh",
			"scripts/hook-timing.sh",
			"scripts/test-db-names.sh",
			"scripts/db-readiness.sh",
			"packages/core/src/db/migrate.ts",
		);
		write(join(fixture, "scripts/cloud-setup.sh"), SETUP, 0o755);
		write(
			join(fixture, ".env.example"),
			"DATABASE_URL=postgresql://questlog:questlog@localhost:5433/questlog\n",
		);
		for (const pkg of ["core", "observability"]) {
			write(
				join(fixture, `packages/${pkg}/src/db/migrations/meta/_journal.json`),
				JSON.stringify({ entries: [{ idx: 0 }] }),
			);
		}
		addStubs({
			psql: PSQL,
			sudo: 'shift 2\nexec "$@"\n',
			pg_isready: "",
			pg_lsclusters: 'echo "16 main 5433 online"\n',
			// Keeps the hook off any real postgresql.conf.
			sed: "",
		});
	});

	const run = (env: Record<string, string> = {}) => {
		const result = spawnSync(
			"/bin/bash",
			[join(fixture, ".claude/hooks/session-db-remote.sh")],
			{
				encoding: "utf8",
				env: {
					PATH: `${stubs}:${dirname(process.execPath)}:/usr/bin:/bin`,
					CLAUDE_PROJECT_DIR: fixture,
					CLAUDE_CODE_REMOTE: "true",
					STUB_CALLS: calls,
					...env,
				},
			},
		);
		return { out: result.stdout.trim(), code: result.status };
	};
	const lastLine = (out: string) => out.split("\n").at(-1);
	const completed = /^session-db-remote\.sh: completed in \d+s$/;

	const statusLines = (out: string) =>
		out.split("\n").filter((line) => line.startsWith("cloud-setup: status"));

	it("does not run the installs when nothing is missing", () => {
		const { out, code } = run();
		expect(code, out).toBe(0);
		expect(recorded()).toEqual(["setup --check", "setup --status"]);
		expect(statusLines(out)).toEqual(["cloud-setup: status []"]);
		expect(lastLine(out)).toMatch(completed);
	});

	it("runs the setup script when something is missing", () => {
		const { out, code } = run({ STUB_CHECK: "1" });
		expect(code, out).toBe(0);
		expect(recorded()).toContain("setup ");
		expect(statusLines(out)).toEqual([
			expect.stringMatching(/\[installed now in \d+s\]$/),
		]);
		expect(lastLine(out)).toMatch(completed);
	});

	it("still starts the databases when only Playwright fails", () => {
		const { out, code } = run({ STUB_CHECK: "1", STUB_INSTALL: "1" });
		expect(code, out).toBe(0);
		expect(recorded()).toContain("setup --check database");
		expect(statusLines(out)).toEqual([
			expect.stringMatching(/\[FAILED installing now after \d+s\]$/),
		]);
		expect(out).toContain("continuing without Playwright");
		expect(lastLine(out)).toMatch(completed);
	});

	it("fails when a database install fails", () => {
		const { out, code } = run({
			STUB_CHECK: "1",
			STUB_INSTALL: "1",
			STUB_DB_CHECK: "1",
		});
		expect(code).toBe(1);
		expect(statusLines(out)[0]).toContain("FAILED");
		expect(out).not.toMatch(/completed in/);
	});

	it("does nothing outside a cloud session", () => {
		const { code } = run({ CLAUDE_CODE_REMOTE: "false" });
		expect(code).toBe(0);
		expect(recorded()).toEqual([]);
	});
});
