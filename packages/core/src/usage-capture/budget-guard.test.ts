import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	checkBudget,
	evaluateBudget,
	parseBudgetConfig,
	resolveMode,
	runBudgetCheckCli,
	shiftSpend,
} from "./budget-guard.js";
import { ticketOfPrompt } from "./budget-guard.js";
import { captureUsage } from "./capture-usage.js";
import type { ShiftFile } from "./shift-file.js";

const limits = {
	lanes: 1,
	usdCap: 15,
	ticketCap: 4,
	shiftsPerDay: 2,
	minHoursBetweenShifts: 5,
};
const config = {
	trialsPassed: false,
	holidayUntil: "2027-01-04T00:00:00Z",
	ticketSource: "files" as const,
	ticketAuthor: "someone",
	modes: {
		trial: limits,
		holiday: { ...limits, lanes: 2, usdCap: 30, ticketCap: 8 },
		normal: { ...limits, shiftsPerDay: 1 },
	},
};

const NOW = new Date("2026-12-24T10:00:00Z");
const shift: ShiftFile = {
	shiftId: "shift-1",
	sessionId: "sess-1",
	startedAt: "2026-12-24T09:00:00Z",
	deadline: "2026-12-24T11:00:00Z",
	mode: "trial",
	ticketsStarted: ["T-001"],
};

let root: string;
let home: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "budget-root-"));
	home = mkdtempSync(join(tmpdir(), "budget-home-"));
	write(join(root, "Docs/tickets/budget.json"), JSON.stringify(config));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

function write(path: string, content: string) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

/** 1M Sonnet 5 output tokens is $10. */
function line(
	id: string,
	outputTokens: number,
	timestamp = "2026-12-24T09:30:00Z",
	model = "claude-sonnet-5",
) {
	return `${JSON.stringify({
		type: "assistant",
		timestamp,
		message: { id, model, usage: { output_tokens: outputTokens } },
	})}\n`;
}

function transcript(relativePath: string, content: string, project = "proj") {
	write(join(home, ".claude/projects", project, relativePath), content);
}

function writeShift(value: ShiftFile = shift) {
	write(join(root, "tmp/shift.json"), JSON.stringify(value));
}

function run(now = NOW, sessionId: string | undefined = "sess-1") {
	const lines: string[] = [];
	const exitCode = runBudgetCheckCli(
		{ projectDir: root, claudeHomeDir: home, now, sessionId },
		(l) => lines.push(l),
	);
	return { exitCode, output: lines.join("\n") };
}

describe("ticketOfPrompt", () => {
	it.each(["T-007", "S-900"])("reads %s", (id) => {
		expect(ticketOfPrompt(`Ticket ${id}: do it`)).toBe(id);
	});
});

describe("resolveMode", () => {
	const passed = { ...config, trialsPassed: true };

	it("is trial until trials pass, even during the holiday", () => {
		expect(resolveMode(config, NOW)).toBe("trial");
	});

	it("is already normal at the exact cutoff instant", () => {
		expect(resolveMode(passed, new Date(passed.holidayUntil))).toBe("normal");
	});

	it("switches from holiday to normal at the cutoff", () => {
		expect(resolveMode(passed, new Date("2027-01-03T23:59:59Z"))).toBe(
			"holiday",
		);
		expect(resolveMode(passed, new Date("2027-01-04T00:00:01Z"))).toBe(
			"normal",
		);
	});
});

describe("parseBudgetConfig", () => {
	it.each([
		["not json", "{"],
		["a missing mode", JSON.stringify({ ...config, modes: {} })],
		[
			"a non-numeric cap",
			JSON.stringify({
				...config,
				modes: { ...config.modes, trial: { ...limits, usdCap: "15" } },
			}),
		],
		["a bad date", JSON.stringify({ ...config, holidayUntil: "soon" })],
		[
			"more than three lanes",
			JSON.stringify({
				...config,
				modes: { ...config.modes, trial: { ...limits, lanes: 4 } },
			}),
		],
		[
			"an unknown ticket source",
			JSON.stringify({ ...config, ticketSource: "labels" }),
		],
		[
			"no ticket source",
			JSON.stringify({ ...config, ticketSource: undefined }),
		],
		["an empty ticket author", JSON.stringify({ ...config, ticketAuthor: "" })],
		[
			"no ticket author",
			JSON.stringify({ ...config, ticketAuthor: undefined }),
		],
	])("rejects %s", (_label, raw) => {
		expect(() => parseBudgetConfig(raw)).toThrow(/budget\.json/);
	});

	it.each(["files", "issues"])("reads ticketSource %s", (ticketSource) => {
		const raw = JSON.stringify({ ...config, ticketSource });
		expect(parseBudgetConfig(raw)).toMatchObject({
			ticketSource,
			ticketAuthor: "someone",
		});
	});

	it("reads the repo's own file, on GitHub issues", () => {
		const real = join(
			import.meta.dirname,
			"../../../../Docs/tickets/budget.json",
		);
		expect(parseBudgetConfig(readFileSync(real, "utf-8"))).toMatchObject({
			ticketSource: "issues",
			ticketAuthor: "alexmeyer27",
		});
	});
});

describe("shiftSpend", () => {
	it("sums the orchestrator and every subagent transcript", () => {
		transcript("sess-1.jsonl", line("a", 100_000));
		transcript("sess-1/subagents/agent-1.jsonl", line("b", 100_000));
		transcript("sess-1/subagents/agent-2.jsonl", line("c", 100_000), "wt");

		const spend = shiftSpend({ shift, claudeHomeDir: home });

		expect(spend.spentUsd).toBeCloseTo(3);
		expect(spend.unpricedModels).toEqual([]);
	});

	it("counts a message once however many lines or files repeat it", () => {
		transcript("sess-1.jsonl", line("a", 100_000).repeat(3));
		transcript("sess-1/subagents/agent-1.jsonl", line("a", 100_000));

		expect(shiftSpend({ shift, claudeHomeDir: home }).spentUsd).toBeCloseTo(1);
	});

	it("takes the last line's usage when a message's output grows", () => {
		transcript(
			"sess-1.jsonl",
			line("a", 1) + line("a", 50_000) + line("a", 100_000),
		);

		expect(shiftSpend({ shift, claudeHomeDir: home }).spentUsd).toBeCloseTo(1);
	});

	it("ignores entries before the shift started", () => {
		transcript(
			"sess-1.jsonl",
			line("old", 900_000, "2026-12-24T08:59:59Z") + line("a", 100_000),
		);

		expect(shiftSpend({ shift, claudeHomeDir: home }).spentUsd).toBeCloseTo(1);
	});

	it("prices each message by the model it used", () => {
		const at = "2026-12-24T09:30:00Z";
		transcript("sess-1.jsonl", line("a", 100_000, at, "claude-opus-5-6"));
		transcript(
			"sess-1/subagents/agent-1.jsonl",
			line("b", 100_000, at, "claude-sonnet-5-6"),
		);
		transcript(
			"sess-1/subagents/agent-2.jsonl",
			line("c", 100_000, at, "claude-haiku-5-5"),
		);

		const spend = shiftSpend({ shift, claudeHomeDir: home });

		expect(spend.spentUsd).toBeCloseTo(2 + 1 + 0.05);
		expect(spend.unpricedModels).toEqual([]);
	});

	it("splits out the agents that were launched for a ticket", () => {
		const prompt = (text: string) =>
			`${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`;
		transcript("sess-1.jsonl", line("a", 100_000));
		transcript(
			"sess-1/subagents/agent-1.jsonl",
			`${prompt("Ticket T-7: git show ...")}${line("b", 100_000)}`,
		);
		transcript(
			"sess-1/subagents/agent-2.jsonl",
			`${prompt("Ticket T-7: git show ... PR #3")}${line("c", 100_000)}`,
		);
		transcript(
			"sess-1/subagents/agent-3.jsonl",
			`${prompt("Look at Ticket T-9: nothing")}${line("d", 100_000)}`,
		);

		const spend = shiftSpend({ shift, claudeHomeDir: home });

		expect(spend.spentUsd).toBeCloseTo(4);
		expect([...spend.byTicket.keys()]).toEqual(["T-7"]);
		expect(spend.byTicket.get("T-7")).toBeCloseTo(2);
	});

	it("tolerates a half-written last line", () => {
		transcript("sess-1.jsonl", `${line("a", 100_000)}{"type":"assis`);

		expect(shiftSpend({ shift, claudeHomeDir: home }).spentUsd).toBeCloseTo(1);
	});
});

describe("checkBudget", () => {
	const ran = (shiftId: string, startedAt: string, endedAt = startedAt) => ({
		shiftId,
		startedAt,
		endedAt,
		started: true,
	});
	const check = (
		records: Parameters<typeof checkBudget>[0]["records"],
		currentShiftId?: string,
	) => checkBudget({ records, limits, now: NOW, currentShiftId });

	it("ignores old shifts and shifts that never started", () => {
		expect(
			check([
				ran("s0", "2026-12-22T10:00:00Z"),
				{ ...ran("s1", NOW.toISOString()), started: false },
			]),
		).toBeNull();
	});

	it("measures the gap from the end of the last shift", () => {
		expect(
			check([ran("s0", "2026-12-24T03:00:00Z", "2026-12-24T06:00:00Z")]),
		).toMatch(/5h/);
	});

	it("refuses a third shift inside 24 hours", () => {
		expect(
			check([
				ran("s0", "2026-12-23T12:00:00Z"),
				ran("s1", "2026-12-23T20:00:00Z"),
			]),
		).toMatch(/2 shifts/);
	});

	it("does not count the current shift against itself", () => {
		expect(check([ran("s0", NOW.toISOString())], "s0")).toBeNull();
	});
});

describe("runBudgetCheckCli", () => {
	it("prints BUDGET_OK with no shift running", () => {
		expect(run()).toEqual({
			exitCode: 0,
			output: "BUDGET_OK 0.00/15 USD, 0/4 tickets, mode trial",
		});
	});

	it("prints live spend under the cap", () => {
		writeShift();
		transcript("sess-1.jsonl", line("a", 100_000));

		expect(run()).toEqual({
			exitCode: 0,
			output: "BUDGET_OK 1.00/15 USD, 1/4 tickets, mode trial",
		});
	});

	it("stops over the spend cap, naming spend and cap", () => {
		writeShift();
		transcript("sess-1.jsonl", line("a", 1_650_000));

		expect(run()).toEqual({
			exitCode: 1,
			output: "BUDGET_EXHAUSTED: spent 16.50 of 15 USD",
		});
	});

	it("stops at spend exactly equal to the cap", () => {
		writeShift();
		transcript("sess-1.jsonl", line("a", 1_500_000));

		expect(run()).toEqual({
			exitCode: 1,
			output: "BUDGET_EXHAUSTED: spent 15.00 of 15 USD",
		});
	});

	it.each(["startedAt", "deadline"] as const)(
		"stops when %s has no time zone",
		(field) => {
			writeShift({ ...shift, [field]: shift[field].replace("Z", "") });
			transcript("sess-1.jsonl", line("a", 1));

			expect(run().output).toMatch(/^BUDGET_EXHAUSTED: bad shift\.json/);
		},
	);

	it("accepts an explicit offset", () => {
		writeShift({ ...shift, startedAt: "2026-12-24T01:00:00-08:00" });
		transcript("sess-1.jsonl", line("a", 100_000));

		expect(run().output).toContain("1.00/15 USD");
	});

	it("stops when the shift starts in the future", () => {
		writeShift({ ...shift, startedAt: "2026-12-24T10:00:01Z" });
		transcript("sess-1.jsonl", line("a", 1));

		const result = run();

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("in the future");
	});

	it("stops when called from a session other than the shift's", () => {
		writeShift();
		transcript("sess-1.jsonl", line("a", 1));

		const result = run(NOW, "sess-resumed");

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("sess-resumed");
	});

	it("skips the session check outside Claude Code", () => {
		writeShift();
		transcript("sess-1.jsonl", line("a", 1));
		const verdict = evaluateBudget({
			projectDir: root,
			claudeHomeDir: home,
			now: NOW,
			sessionId: undefined,
		});

		expect(verdict.ok).toBe(true);
	});

	it("keeps the mode the shift started in across the cutoff", () => {
		write(
			join(root, "Docs/tickets/budget.json"),
			JSON.stringify({ ...config, trialsPassed: true }),
		);
		writeShift({
			...shift,
			startedAt: "2027-01-03T23:00:00Z",
			deadline: "2027-01-04T01:00:00Z",
		});
		transcript("sess-1.jsonl", line("a", 1));

		expect(run(new Date("2027-01-04T00:30:00Z")).output).toContain(
			"/30 USD, 1/8 tickets, mode holiday",
		);
	});

	it("still reports the spend cap when a model is unpriced", () => {
		writeShift();
		transcript(
			"sess-1.jsonl",
			line("a", 2_000_000) +
				line("b", 10, "2026-12-24T09:30:00Z", "claude-opus-4-8"),
		);
		const verdict = evaluateBudget({
			projectDir: root,
			claudeHomeDir: home,
			now: NOW,
			sessionId: "sess-1",
		});

		expect(verdict.line).toContain("no price for model claude-opus-4-8");
		expect(verdict.spendCapHit).toBe(true);
	});

	it.each(["tmp/worktrees/T-001", ".claude/worktrees/some-name"])(
		"finds the primary checkout's shift file from %s",
		(path) => {
			const worktree = join(root, path);
			write(join(worktree, "Docs/tickets/budget.json"), JSON.stringify(config));
			writeShift();
			transcript("sess-1.jsonl", line("a", 100_000));
			const lines: string[] = [];

			runBudgetCheckCli(
				{
					projectDir: worktree,
					claudeHomeDir: home,
					now: NOW,
					sessionId: "sess-1",
				},
				(l) => lines.push(l),
			);

			expect(lines[0]).toContain("1.00/15 USD");
		},
	);

	it("stops at the ticket cap independently of spend", () => {
		writeShift({ ...shift, ticketsStarted: ["1", "2", "3", "4"] });
		transcript("sess-1.jsonl", line("a", 1));

		const result = run();

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("4 of 4 tickets");
	});

	it("reports the last ticket as the ticket cap only, not the spend cap", () => {
		writeShift({ ...shift, ticketsStarted: ["1", "2", "3", "4"] });
		transcript("sess-1.jsonl", line("a", 100_000));
		const evaluate = () =>
			evaluateBudget({
				projectDir: root,
				claudeHomeDir: home,
				now: NOW,
				sessionId: "sess-1",
			});

		expect(evaluate()).toMatchObject({
			ok: false,
			ticketCapHit: true,
			spendCapHit: false,
		});

		transcript("sess-1.jsonl", line("a", 1_500_000));
		expect(evaluate()).toMatchObject({
			ticketCapHit: true,
			spendCapHit: true,
		});
	});

	it("stops on an unpriced model and names it", () => {
		writeShift();
		transcript(
			"sess-1.jsonl",
			line("a", 10, "2026-12-24T09:30:00Z", "claude-opus-4-8") +
				line("b", 0, "2026-12-24T09:30:00Z", "<synthetic>"),
		);

		const result = run();

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("no price for model claude-opus-4-8");
		expect(result.output).not.toContain("synthetic");
	});

	it("stops when the shift's transcript is missing", () => {
		writeShift();

		const result = run();

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("no transcript for session sess-1");
	});

	it("stops after the shift's deadline", () => {
		writeShift();

		const result = run(new Date("2026-12-24T11:00:01Z"));

		expect(result.exitCode).toBe(1);
		expect(result.output).toContain("deadline");
	});

	it.each([
		["budget.json", "Docs/tickets/budget.json"],
		["shift.json", "tmp/shift.json"],
	])("stops on a corrupt %s", (name, path) => {
		write(join(root, path), "{nope");

		const result = run();

		expect(result.exitCode).toBe(1);
		expect(result.output).toMatch(new RegExp(`^BUDGET_EXHAUSTED: .*${name}`));
	});
});

describe("captureUsage in a shift", () => {
	const capture = (sessionId: string) => {
		const path = join(root, "transcript.jsonl");
		write(path, line("a", 1));
		return captureUsage(
			{ transcript_path: path, session_id: sessionId },
			root,
			{ resolveTicketId: () => "T-001" },
		).artifact;
	};

	it("stamps captured_at, and shift_id only for the shift's session", () => {
		writeShift();

		expect(capture("sess-1")?.shift_id).toBe("shift-1");
		expect(capture("daytime")?.shift_id).toBeUndefined();
		expect(capture("daytime")?.captured_at).toMatch(/^\d{4}-.*Z$/);
	});
});
