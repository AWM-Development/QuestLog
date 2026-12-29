import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readShiftFile } from "./shift-file.js";
import { formatRecord } from "./shift-record.js";
import { runShiftCli } from "./start-shift.js";
import { writeTrialBudget } from "./test-helpers.js";

const NOW = new Date("2026-12-24T22:00:00Z");

let root: string;
let home: string;
let lines: string[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "start-shift-")));
	home = mkdtempSync(join(tmpdir(), "start-shift-home-"));
	lines = [];
	mkdirSync(join(root, "Docs/tickets"), { recursive: true });
	writeTrialBudget(root);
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
	it("still counts a shift whose unmerged record was deleted", () => {
		const first = new Date("2026-12-24T01:00:00Z");
		const second = new Date("2026-12-24T12:00:00Z");
		expect(run(["start"], { now: first })).toBe(0);
		expect(run(["start"], { now: second })).toBe(0);

		expect(run(["start"], { now: NOW })).toBe(1);
		expect(lines.join("\n")).toContain("already ran 2 shifts");
	});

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
		const records = join(root, "Docs/tickets/shift-records");
		mkdirSync(records);
		writeFileSync(
			join(records, "2026-12-24-earlier.md"),
			formatRecord(
				{
					shiftId: "earlier",
					sessionId: "other",
					mode: "trial",
					started: true,
					startedAt: "2026-12-24T20:00:00Z",
					endedAt: "2026-12-24T21:00:00Z",
					spentUsd: 1,
					capUsd: 15,
					tickets: [],
					mergeOrder: [],
					reverts: [],
					securityFinding: false,
					stopReason: "done",
				},
				"",
			),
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

	it("fails past the cap and leaves the file alone", () => {
		run(["start"]);
		for (const id of ["T-1", "T-2", "T-3", "T-4"]) {
			expect(run(["add-ticket", id])).toBe(0);
		}
		const before = readFileSync(shiftPath(), "utf-8");
		expect(run(["add-ticket", "T-5"])).toBe(1);
		expect(lines.pop()).toContain("cap is 4 tickets");
		expect(readFileSync(shiftPath(), "utf-8")).toBe(before);
		expect(run(["add-ticket", "T-4"])).toBe(0);
	});

	it("holds the cap over a file that lists a ticket twice", () => {
		run(["start"]);
		const shift = readShiftFile(shiftPath());
		const ticketsStarted = ["T-1", "T-1", "T-2", "T-3", "T-4"];
		writeFileSync(shiftPath(), JSON.stringify({ ...shift, ticketsStarted }));
		expect(run(["add-ticket", "T-5"])).toBe(1);
		expect(readShiftFile(shiftPath()).ticketsStarted).toEqual(ticketsStarted);
		expect(run(["add-ticket", "T-4"])).toBe(0);
	});

	it("records a private ticket's id", () => {
		run(["start"]);
		expect(run(["add-ticket", "S-900"])).toBe(0);
	});

	it.each([[["add-ticket", "seven"]], [["add-ticket"]]])(
		"refuses %j",
		(args) => {
			run(["start"]);
			expect(run(args)).toBe(1);
			expect(readShiftFile(shiftPath()).ticketsStarted).toEqual([]);
		},
	);

	it("is refused from any session but the shift's own", () => {
		run(["start"]);
		expect(run(["add-ticket", "T-7"], { sessionId: "other" })).toBe(1);
		expect(run(["add-ticket", "T-7"], { sessionId: "" })).toBe(1);
		expect(readShiftFile(shiftPath()).ticketsStarted).toEqual([]);
	});

	it("fails with no shift running", () => {
		expect(run(["add-ticket", "T-7"])).toBe(1);
		expect(existsSync(shiftPath())).toBe(false);
	});
});
