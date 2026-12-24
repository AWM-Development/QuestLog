import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	parseRecord,
	plansBranch,
	recordBranch,
} from "../../core/src/usage-capture/shift-record.js";
import type { PullDetails } from "./pulls.js";
import { checkRuns, pull, verdict } from "./test-helpers.js";
import { runWriteShiftRecord } from "./write-shift-record.js";

const START = "2026-12-24T09:00:00.000Z";
const RECORD = "Docs/tickets/shift-records/2026-12-24-shift-1.md";
const WORKTREE = "tmp/worktrees/shift-1";
const limits = {
	lanes: 1,
	usdCap: 15,
	ticketCap: 4,
	shiftsPerDay: 2,
	minHoursBetweenShifts: 5,
};

let root: string;
let home: string;
let lines: string[];

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "record-root-"));
	home = mkdtempSync(join(tmpdir(), "record-home-"));
	lines = [];
	put(
		join(root, "Docs/tickets/budget.json"),
		JSON.stringify({
			trialsPassed: false,
			holidayUntil: "2027-01-04T00:00:00Z",
			modes: { trial: limits, holiday: limits, normal: limits },
		}),
	);
	mkdirSync(join(root, `${WORKTREE}/Docs/tickets`), {
		recursive: true,
	});
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

function put(path: string, content: string) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

const shiftFile = (ticketsStarted: string[]) =>
	put(
		join(root, "tmp/shift.json"),
		JSON.stringify({
			shiftId: "shift-1",
			sessionId: "sess",
			startedAt: START,
			deadline: "2026-12-24T11:00:00.000Z",
			mode: "trial",
			ticketsStarted,
		}),
	);

/** 100k Sonnet 5 output tokens is $1. */
const message = (id: string) =>
	`${JSON.stringify({
		type: "assistant",
		timestamp: "2026-12-24T09:30:00Z",
		message: {
			id,
			model: "claude-sonnet-5",
			usage: { output_tokens: 100_000 },
		},
	})}\n`;

function transcripts() {
	const dir = join(home, ".claude/projects/p");
	put(join(dir, "sess.jsonl"), message("a"));
	put(
		join(dir, "sess/subagents/agent-1.jsonl"),
		`${JSON.stringify({ type: "user", message: { content: "Ticket T-001: git show x" } })}\n${message("b")}`,
	);
}

function run(
	argv: string[] = [],
	{
		pulls = [] as PullDetails[],
		now = "2026-12-24T10:30:00.000Z",
		fails = false,
		comments = (n: number) => [verdict(`sha${n}`)],
		checks = (_sha: string) => checkRuns(),
	} = {},
) {
	return runWriteShiftRecord(
		argv,
		{
			root,
			claudeHomeDir: home,
			now: new Date(now),
			sessionId: "sess",
			pulls: () => {
				if (fails) throw new Error("gh is down");
				return pulls;
			},
			me: () => "alex",
			comments,
			checks,
			runIds: (sha) => (sha === "sha11" ? [501, 502] : []),
		},
		(line) => lines.push(line),
	);
}

const read = (dir = WORKTREE) =>
	parseRecord(readFileSync(join(root, dir, RECORD), "utf-8"), RECORD);

describe("write-shift-record", () => {
	it("records a full shift from the shift file, spend and GitHub", () => {
		shiftFile(["T-001", "T-002", "T-003"]);
		transcripts();
		put(join(root, `${WORKTREE}/Docs/tickets/blocked/T-003-x.md`), "# T-003");
		const code = run(["--stop", "nothing left to pick"], {
			pulls: [
				pull({
					number: 10,
					head: "feat/m/t-001-a",
					mergedAt: "2026-12-24T10:00:00Z",
					state: "closed",
				}),
				pull({ number: 11, head: "claude/x", title: "T-002: b" }),
				pull({ number: 9, head: "chore/shift-1" }),
				pull({
					number: 12,
					head: "fix/revert-abc",
					title: "Revert abc: dev smoke test failed",
					createdAt: "2026-12-24T10:10:00Z",
					mergedAt: "2026-12-24T10:20:00Z",
					state: "closed",
				}),
				pull({
					number: 14,
					title: "Revert def: still open",
					createdAt: "2026-12-24T10:15:00Z",
				}),
				pull({ number: 3, head: "feat/m/t-001-old", sameRepo: false }),
			],
		});

		expect(code).toBe(0);
		expect(read().record).toEqual({
			shiftId: "shift-1",
			sessionId: "sess",
			mode: "trial",
			started: true,
			startedAt: START,
			endedAt: "2026-12-24T10:30:00.000Z",
			spentUsd: 2,
			capUsd: 15,
			tickets: [
				{ id: "T-001", outcome: "merged", prs: [10], usd: 1 },
				{ id: "T-002", outcome: "ready", prs: [11], usd: null },
				{ id: "T-003", outcome: "blocked", prs: [], usd: null },
			],
			mergeOrder: [9, 11],
			reverts: [12],
			securityFinding: false,
			stopReason: "nothing left to pick",
		});
		expect(read().body).toContain("## Needs Alex");
		expect(read().body.split("\n## ")[0]).toBe(
			`## For Alex

1. Merge the plans PR first: https://github.com/o/r/pull/9
2. Then re-run ALL checks on each ticket PR, not only the failed ones (the scope check passed without a plan): \`gh run rerun 501\`, \`gh run rerun 502\`
3. Merge in this order: https://github.com/o/r/pull/11
4. Merge this record PR last.
`,
		);
	});

	const trialPulls = [
		pull({ number: 9, head: "chore/shift-1" }),
		pull({ number: 11, head: "feat/m/t-001-a" }),
		pull({ number: 12, head: "feat/m/t-002-b" }),
		pull({ number: 13, head: "feat/m/t-003-c" }),
		pull({ number: 14, head: "feat/m/t-004-d" }),
	];
	const four = ["T-001", "T-002", "T-003", "T-004"];

	it("offers only reviewed, green PRs for merging, and says why not for the rest", () => {
		shiftFile(four);

		run([], {
			pulls: trialPulls,
			comments: (n) =>
				n === 12 ? [] : [verdict(n === 13 ? "older" : `sha${n}`)],
			checks: (sha) =>
				checkRuns(
					sha === "sha14" ? { "Lint · Typecheck · Test": "failure" } : {},
				),
		});

		expect(read().record.mergeOrder).toEqual([9, 11]);
		const [block] = read().body.split("\n## ");
		expect(block).toContain(
			"Merge in this order: https://github.com/o/r/pull/11\n",
		);
		expect(block).toContain("pull/12 (no review)");
		expect(block).toContain("pull/13 (review of an older commit)");
		expect(block).toContain("pull/14 (check failed: Lint · Typecheck · Test");
	});

	it("says which PR only the must-approve list holds", () => {
		shiftFile(["T-001"]);

		run([], {
			pulls: trialPulls.slice(0, 2),
			checks: (sha) =>
				checkRuns(sha === "sha11" ? { "Human-list guard": "failure" } : {}),
		});

		expect(read().record.mergeOrder).toEqual([9, 11]);
		expect(read().body).toContain(
			"Add `alex-approved` to what only the must-approve list holds: https://github.com/o/r/pull/11",
		);
	});

	it("offers nothing while the plans PR isn't ready", () => {
		shiftFile(["T-001"]);

		run([], {
			pulls: trialPulls.slice(0, 2),
			comments: (n) => (n === 9 ? [] : [verdict(`sha${n}`)]),
		});

		expect(read().record.mergeOrder).toEqual([]);
		expect(read().body).toContain(
			"Merge nothing yet: the plans PR is not ready (no review)",
		);
		expect(read().body).not.toContain("Merge in this order");
	});

	it.each([
		["its ticket's", "Ticket T-001: x", null],
		["the orchestrator's", "plan it", 1],
	])(
		"records spend it can't price as unknown, %s",
		(_whose, prompt, ticketUsd) => {
			shiftFile(["T-001"]);
			transcripts();
			put(
				join(home, ".claude/projects/p/sess/subagents/agent-2.jsonl"),
				`${JSON.stringify({ type: "user", message: { content: prompt } })}\n${message("c").replace("claude-sonnet-5", "claude-next")}`,
			);

			run();

			expect(read().record.spentUsd).toBeNull();
			expect(read().record.tickets).toMatchObject([{ usd: ticketUsd }]);
		},
	);

	it("pushes and looks for the branches the routine names", () => {
		const routine = readFileSync(
			resolve(__dirname, "../../../Docs/tickets/EXECUTOR_ROUTINE.md"),
			"utf-8",
		);
		for (const branch of [
			plansBranch("<shiftId>"),
			recordBranch("<shiftId>"),
		]) {
			expect(routine).toContain(`HEAD:refs/heads/${branch}\n`);
		}
		expect(routine).toContain(
			"rejects the record's branch name, push to the session's `claude/*` branch",
		);
	});

	it("still records a crashed shift when GitHub and the transcripts are gone", () => {
		shiftFile(["T-001"]);

		const code = run(["--stop", "crashed"], {
			now: "2026-12-25T08:00:00.000Z",
			fails: true,
		});

		expect(code).toBe(0);
		expect(read().record).toMatchObject({
			endedAt: "2026-12-24T11:00:00.000Z",
			spentUsd: null,
			tickets: [{ id: "T-001", outcome: "unknown", prs: [], usd: null }],
			stopReason: "crashed",
		});
		expect(lines.join("\n")).toMatch(/gh is down/);
		expect(lines.join("\n")).toMatch(/no transcript/);
	});

	it("records a shift that never started", () => {
		const code = run([
			"--not-started",
			"SHIFT_NOT_STARTED: ENV_UNHEALTHY: disk: full",
			"--id",
			"shift-20261224-0900",
		]);

		expect(code).toBe(0);
		const [path] = lines.join("\n").match(/\S+shift-records\/\S+\.md/) ?? [];
		const { record } = parseRecord(readFileSync(String(path), "utf-8"), "r");
		expect(record).toMatchObject({
			started: false,
			tickets: [],
			spentUsd: 0,
			shiftId: "shift-20261224-0900",
			stopReason: "SHIFT_NOT_STARTED: ENV_UNHEALTHY: disk: full",
		});
	});

	it("keeps the prose when run again", () => {
		shiftFile([]);
		run();
		const path = join(root, WORKTREE, RECORD);
		writeFileSync(
			path,
			readFileSync(path, "utf-8").replace("## Needs Alex", "## Mine"),
		);
		const once = read().body;

		run(["--security-finding", "--stop", "out of time"]);

		expect(read().body).toBe(once);
		expect(read().record).toMatchObject({
			securityFinding: true,
			stopReason: "out of time",
		});
	});

	it("writes to the checkout itself when there is no shift worktree", () => {
		rmSync(join(root, "tmp/worktrees"), { recursive: true });
		shiftFile([]);

		expect(run()).toBe(0);
		expect(existsSync(join(root, RECORD))).toBe(true);
	});

	it.each([[[]], [["--stop"]], [["--nope"]]])(
		"refuses %j with no shift running or a bad option",
		(argv) => {
			expect(run(argv)).toBe(1);
			expect(lines.join("\n")).toContain("RECORD_FAILED");
		},
	);
});
