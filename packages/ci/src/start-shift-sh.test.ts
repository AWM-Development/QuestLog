import { spawnSync } from "node:child_process";
import {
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
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repo = resolve(__dirname, "../../..");

let root: string;
let home: string;

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "start-shift-")));
	home = mkdtempSync(join(tmpdir(), "start-shift-home-"));
	const projects = join(home, ".claude/projects/p");
	mkdirSync(projects, { recursive: true });
	writeFileSync(join(projects, "sess.jsonl"), "");
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

describe("scripts/start-shift.sh", () => {
	const git = (cwd: string, ...args: string[]) => {
		const result = spawnSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ cwd, encoding: "utf-8" },
		);
		expect(result.status, result.stderr).toBe(0);
	};

	/** A checkout of an origin whose develop holds the script and a stub preflight. */
	function checkout(preflight: string) {
		const origin = join(root, "origin");
		const clone = join(root, "clone");
		mkdirSync(join(origin, "scripts"), { recursive: true });
		mkdirSync(join(origin, "Docs/tickets"), { recursive: true });
		for (const name of ["start-shift.sh", "fetch-shift-refs.sh"]) {
			cpSync(join(repo, "scripts", name), join(origin, "scripts", name));
		}
		cpSync(
			join(repo, "Docs/tickets/budget.json"),
			join(origin, "Docs/tickets/budget.json"),
		);
		writeFileSync(join(origin, "scripts/executor-env-preflight.sh"), preflight);
		cpSync(
			join(repo, "packages/core/src/usage-capture"),
			join(origin, "packages/core/src/usage-capture"),
			{ recursive: true },
		);
		writeFileSync(
			join(origin, "packages/core/package.json"),
			'{"type":"module"}',
		);
		writeFileSync(join(origin, ".gitignore"), "node_modules\ntmp/\n");
		git(origin, "init", "-q", "-b", "develop");
		git(origin, "add", "-A");
		git(origin, "commit", "-qm", "init");
		git(root, "clone", "-q", origin, clone);
		symlinkSync(
			join(repo, "packages/core/node_modules"),
			join(clone, "packages/core/node_modules"),
		);
		return clone;
	}

	const script = (cwd: string, ...args: string[]) =>
		spawnSync("bash", ["scripts/start-shift.sh", ...args], {
			cwd,
			encoding: "utf-8",
			env: { ...process.env, HOME: home, CLAUDE_CODE_SESSION_ID: "sess" },
		});

	it("writes the shift file when the preflight and budget pass", () => {
		const clone = checkout("echo ENV_OK\n");
		const result = script(clone);
		expect(result.status, result.stdout + result.stderr).toBe(0);
		expect(
			JSON.parse(readFileSync(join(clone, "tmp/shift.json"), "utf-8")),
		).toMatchObject({ sessionId: "sess", ticketsStarted: [] });
	});

	it("counts a shift recorded on a branch that isn't merged", () => {
		const clone = checkout("echo ENV_OK\n");
		const origin = join(root, "origin");
		const now = new Date().toISOString();
		git(origin, "checkout", "-q", "-b", "chore/shift-earlier");
		mkdirSync(join(origin, "Docs/tickets/shift-records"));
		writeFileSync(
			join(origin, "Docs/tickets/shift-records/2026-12-24-earlier.md"),
			`<!-- shift-record\n${JSON.stringify({
				shiftId: "earlier",
				mode: "trial",
				started: true,
				startedAt: now,
				endedAt: now,
				tickets: [],
				mergeOrder: [],
				reverts: [],
			})}\n-->\n`,
		);
		git(origin, "add", "-A");
		git(origin, "commit", "-qm", "record");
		git(origin, "checkout", "-q", "develop");

		const result = script(clone);

		expect(result.status, result.stdout + result.stderr).toBe(1);
		expect(result.stdout).toContain("BUDGET_EXHAUSTED");
		expect(existsSync(join(clone, "tmp/shift.json"))).toBe(false);
	});

	it("writes nothing when the preflight fails", () => {
		const clone = checkout("echo 'ENV_UNHEALTHY: disk: full'; exit 1\n");
		const result = script(clone);
		expect(result.status).toBe(1);
		expect(result.stdout).toContain("SHIFT_NOT_STARTED");
		expect(result.stdout).toContain("ENV_UNHEALTHY: disk: full");
		expect(existsSync(join(clone, "tmp/shift.json"))).toBe(false);
	});

	it("refuses a checkout whose controls differ from develop", () => {
		const clone = checkout("echo ENV_OK\n");
		writeFileSync(join(clone, "Docs/tickets/budget.json"), "{}");
		const result = script(clone);
		expect(result.status).toBe(1);
		expect(result.stdout).toContain("differs from origin/develop");
		expect(existsSync(join(clone, "tmp/shift.json"))).toBe(false);
	});

	it("refuses to start from a worktree", () => {
		const clone = checkout("echo ENV_OK\n");
		git(clone, "worktree", "add", "-q", "tmp/worktrees/T-1", "-b", "t1");
		const result = script(join(clone, "tmp/worktrees/T-1"));
		expect(result.status).toBe(1);
		expect(result.stdout).toContain("primary checkout");
		expect(existsSync(join(clone, "tmp/shift.json"))).toBe(false);
	});

	/** A stand-in for packages/ci's tsx: it prints what it was run on. */
	function withCiStub(clone: string, exit = 0) {
		const bin = join(clone, "packages/ci/node_modules/.bin");
		mkdirSync(bin, { recursive: true });
		writeFileSync(
			join(bin, "tsx"),
			`#!/bin/sh\necho "ran $1"\nexit ${exit}\n`,
			{
				mode: 0o755,
			},
		);
		return clone;
	}
	const repair = "ran packages/ci/src/repair-status.ts";

	it.each([0, 1])(
		"repairs statuses after a shift starts, whatever that exits with: %i",
		(exit) => {
			const result = script(withCiStub(checkout("echo ENV_OK\n"), exit));
			expect(result.status, result.stdout + result.stderr).toBe(0);
			expect(result.stdout.trimEnd().endsWith(repair)).toBe(true);
		},
	);

	it("repairs nothing when the shift doesn't start", () => {
		const result = script(withCiStub(checkout("exit 1\n")));
		expect(result.status).toBe(1);
		expect(result.stdout).not.toContain(repair);
	});

	it.each(["--dry-run", "--pick"])("repairs nothing on %s", (mode) => {
		const result = script(withCiStub(checkout("echo ENV_OK\n")), mode);
		expect(result.stdout).toContain("ran packages/ci/src/pick-tickets.ts");
		expect(result.stdout).not.toContain(repair);
	});
});
