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
// Spawns the real script.
import "../../../ci/src/test-setup.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readShiftFile } from "./shift-file.js";
import { runShiftCli } from "./start-shift.js";

const repo = resolve(__dirname, "../../../..");
const NOW = new Date("2026-12-24T22:00:00Z");

let root: string;
let home: string;
let lines: string[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "start-shift-")));
	home = mkdtempSync(join(tmpdir(), "start-shift-home-"));
	lines = [];
	mkdirSync(join(root, "Docs/tickets"), { recursive: true });
	cpSync(
		join(repo, "Docs/tickets/budget.json"),
		join(root, "Docs/tickets/budget.json"),
	);
	transcript(home, "sess");
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

function transcript(dir: string, session: string) {
	const projects = join(dir, ".claude/projects/p");
	mkdirSync(projects, { recursive: true });
	writeFileSync(join(projects, `${session}.jsonl`), "");
}

const run = (
	args: string[],
	{ sessionId = "sess", projectDir = root, now = NOW } = {},
) =>
	runShiftCli(
		args,
		{
			projectDir,
			claudeHomeDir: home,
			now,
			sessionId: sessionId || undefined,
		},
		(line) => lines.push(line),
	);

const shiftPath = () => join(root, "tmp/shift.json");

describe("start", () => {
	it("writes a 120 minute shift file for this session", () => {
		expect(run(["start"])).toBe(0);
		const shift = readShiftFile(shiftPath());
		expect(shift).toMatchObject({
			sessionId: "sess",
			startedAt: "2026-12-24T22:00:00.000Z",
			deadline: "2026-12-25T00:00:00.000Z",
			mode: "trial",
			ticketsStarted: [],
		});
		expect(shift.shiftId).toMatch(/^shift-20261224T220000/);
		expect(lines.join("\n")).toContain("SHIFT_STARTED");
	});

	it("refuses without a session id", () => {
		expect(run(["start"], { sessionId: "" })).toBe(1);
		expect(existsSync(shiftPath())).toBe(false);
		expect(lines.join("\n")).toContain("SHIFT_NOT_STARTED");
	});

	it("refuses while another shift is running, and leaves its file", () => {
		run(["start"]);
		const before = readFileSync(shiftPath(), "utf-8");
		expect(run(["start"])).toBe(1);
		expect(readFileSync(shiftPath(), "utf-8")).toBe(before);
	});

	it("replaces a file left by a shift past its deadline", () => {
		run(["start"]);
		const later = new Date("2026-12-25T06:00:00Z");
		expect(run(["start"], { now: later })).toBe(0);
		expect(readShiftFile(shiftPath()).startedAt).toBe(later.toISOString());
	});

	it("refuses when the budget says stop", () => {
		const reports = join(root, "Docs/tickets/cost-reports");
		mkdirSync(reports);
		writeFileSync(
			join(reports, "T-1.usage.json"),
			JSON.stringify({
				shift_id: "earlier",
				captured_at: "2026-12-24T21:00:00Z",
			}),
		);
		expect(run(["start"])).toBe(1);
		expect(existsSync(shiftPath())).toBe(false);
		expect(lines.join("\n")).toContain("BUDGET_EXHAUSTED");
	});

	it("refuses when it can't read the budget", () => {
		rmSync(join(root, "Docs/tickets/budget.json"));
		expect(run(["start"])).toBe(1);
		expect(existsSync(shiftPath())).toBe(false);
	});

	it("writes to the primary checkout when run for a worktree", () => {
		const worktree = join(root, "tmp/worktrees/T-1");
		mkdirSync(join(worktree, "Docs/tickets"), { recursive: true });
		cpSync(
			join(root, "Docs/tickets/budget.json"),
			join(worktree, "Docs/tickets/budget.json"),
		);
		expect(run(["start"], { projectDir: worktree })).toBe(0);
		expect(existsSync(shiftPath())).toBe(true);
	});
});

describe("describe", () => {
	it("prints mode and limits and writes nothing", () => {
		expect(run(["describe"])).toBe(0);
		const out = lines.join("\n");
		expect(out).toContain("mode: trial");
		expect(out).toContain("1 lane, 15 USD, 4 tickets, 120 minutes");
		expect(out).toContain("BUDGET_OK");
		expect(existsSync(join(root, "tmp"))).toBe(false);
	});
});

describe("room", () => {
	it("is the whole cap with no shift, and shrinks as tickets start", () => {
		expect(run(["room"])).toBe(0);
		expect(lines.pop()).toBe("4 4");
		run(["start"]);
		run(["add-ticket", "T-7"]);
		run(["room"]);
		expect(lines.pop()).toBe("3 4 T-7");
	});
});

describe("add-ticket", () => {
	it("adds a ticket once", () => {
		run(["start"]);
		expect(run(["add-ticket", "T-7"])).toBe(0);
		expect(run(["add-ticket", "T-7"])).toBe(0);
		expect(readShiftFile(shiftPath()).ticketsStarted).toEqual(["T-7"]);
	});

	it.each([[["add-ticket", "seven"]], [["add-ticket"]]])(
		"refuses %j",
		(args) => {
			run(["start"]);
			expect(run(args)).toBe(1);
			expect(readShiftFile(shiftPath()).ticketsStarted).toEqual([]);
		},
	);

	it("fails with no shift running", () => {
		expect(run(["add-ticket", "T-7"])).toBe(1);
		expect(existsSync(shiftPath())).toBe(false);
	});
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
		cpSync(
			join(repo, "scripts/start-shift.sh"),
			join(origin, "scripts/start-shift.sh"),
		);
		cpSync(
			join(root, "Docs/tickets/budget.json"),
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
		expect(readShiftFile(join(clone, "tmp/shift.json")).sessionId).toBe("sess");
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
});
