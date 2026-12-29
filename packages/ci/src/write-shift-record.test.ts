import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	COMMAND_TIMEOUT_MS,
	parseRecord,
	plansBranch,
	recordBranch,
} from "../../core/src/usage-capture/shift-record.js";
import { type ListedIssue, SECURITY_REPO } from "./issues.js";
import { realDeps as factsDeps, gatherFacts } from "./morning-facts.js";
import type { GuardVerdict } from "./pr-guard.js";
import { type PullDetails, commandLines } from "./pulls.js";
import { checkRuns, countedVerdict, pull, verdict } from "./test-helpers.js";
import { realDeps, runWriteShiftRecord } from "./write-shift-record.js";

const START = "2026-12-24T09:00:00.000Z";
const UNREAD = "- Blocked tickets unknown: the issues couldn't be listed: ";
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
			ticketSource: "files",
			ticketAuthor: "someone",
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

type Check = (pr: PullDetails) => GuardVerdict;

/** A guard that holds the PRs named. */
const holds =
	(...numbers: number[]): Check =>
	(pr) => ({ outcome: numbers.includes(pr.number) ? "waiting" : "passed" });

function run(
	argv: string[] = [],
	{
		pulls = [] as PullDetails[],
		now = "2026-12-24T10:30:00.000Z",
		fails = false,
		comments = (n: number) => [verdict(`sha${n}`)],
		checks = (_sha: string) => checkRuns(),
		check = holds() as Check,
		close = () => {},
		develop = new Map<string, string>(),
		ownIssues = (): ListedIssue[] | null => null,
		securityTickets = (): ListedIssue[] | null => [
			issue(900, { id: "S-900" }),
			issue(901, { id: "S-901" }),
		],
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
			guard: { check, close },
			developTickets: () => develop,
			ownIssues,
			securityTickets,
			retryWaitMs: 0,
		},
		(line) => lines.push(line),
	);
}

const forAlex = () => read().body.split("\n## ")[0] ?? "";

const section = (heading: string) =>
	read()
		.body.split(/^## /m)
		.find((part) => part.startsWith(heading)) ?? "";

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
			securityFinding: 0,
			stopReason: "nothing left to pick",
			needs: expect.any(Array),
			asks: [],
			filed: {},
		});
		expect(forAlex()).toBe(
			`## For Alex

3 things need you, in this order.

1. Merge the plans first: https://github.com/o/r/pull/9
2. b (T-002): merge: https://github.com/o/r/pull/11. After the plans, first re-run its \`Ticket Guards (Gate · Scope · Report)\` check.
3. Last, merge this report's own PR.
`,
		);
		expect(lines).toContain("TELL_ALEX: 3 things need you.");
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
		expect(forAlex()).toContain("merge: https://github.com/o/r/pull/11");
		expect(forAlex()).not.toMatch(/pull\/1[234]/);
		const unfinished = section("Unfinished and next command");
		expect(unfinished).toContain("pull/12 (no review)");
		expect(unfinished).toContain("pull/13 (review of an older commit)");
		expect(unfinished).toContain(
			"pull/14 (check failed: Lint · Typecheck · Test",
		);
	});

	it("says which PR only the must-approve list holds", () => {
		shiftFile(["T-001"]);

		run([], {
			pulls: trialPulls.slice(0, 2),
			check: holds(11),
		});

		expect(read().record.mergeOrder).toEqual([9, 11]);
		expect(forAlex()).toContain(
			"merge (it waits for your alex-approved label): https://github.com/o/r/pull/11",
		);
	});

	it("removes the guard's checkout when it is done", () => {
		shiftFile(["T-001"]);
		const close = vi.fn();

		run([], { close });

		expect(close).toHaveBeenCalledOnce();
	});

	it("is still written when the guard can't run for a PR, saying why", () => {
		shiftFile(["T-001"]);

		const code = run([], {
			pulls: trialPulls.slice(0, 2),
			check: (pr) =>
				pr.number === 11
					? { outcome: null, why: "no network" }
					: { outcome: "passed" },
		});

		expect(code).toBe(0);
		expect(read().record.mergeOrder).toEqual([9]);
		expect(section("Unfinished and next command")).toContain(
			"pull/11 (must-approve guard couldn't run: no network)",
		);
	});

	it("offers nothing while the plans PR isn't ready", () => {
		shiftFile(["T-001"]);

		run([], {
			pulls: trialPulls.slice(0, 2),
			comments: (n) => (n === 9 ? [] : [verdict(`sha${n}`)]),
		});

		expect(read().record.mergeOrder).toEqual([]);
		expect(forAlex()).not.toContain("https://");
		expect(section("Unfinished and next command")).toContain(
			"pull/9 (no review)",
		);
		expect(section("Unfinished and next command")).toContain(
			"- Waiting on the plans: https://github.com/o/r/pull/11",
		);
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
			readFileSync(path, "utf-8").replace("## Notes", "## Mine"),
		);
		const prose = () => read().body.replace(forAlex(), "");
		const once = prose();

		run(["--security-finding", "900", "--stop", "out of time"]);

		expect(prose()).toBe(once);
		expect(read().record).toMatchObject({
			securityFinding: 1,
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

const noted = (sha: string, open: number, extra = "") => [
	{
		author: "alex",
		body: `Notes.\n\n${extra}Open findings: ${open}\n\nReviewed commit: ${sha}\nPASS-WITH-NOTES`,
	},
];
const ticket = (id: string, dir = "backlog") =>
	put(join(root, `${WORKTREE}/Docs/tickets/${dir}/${id}-x.md`), `# ${id}\n`);
const onePr = [pull({ number: 11, head: "feat/m/t-001-a" })];
const twoOpen = { pulls: onePr, comments: () => noted("sha11", 2) };

describe("write-shift-record, review findings", () => {
	beforeEach(() => shiftFile(["T-001"]));

	it("refuses while a PR has more open findings than tickets", () => {
		ticket("T-238");

		expect(run(["--filed", "11=T-238"], twoOpen)).toBe(1);

		expect(lines.join("\n")).toContain(
			"RECORD_FAILED: PR #11 has 2 open findings and 1 ticket or reason",
		);
		expect(lines.join("\n")).toContain(
			'A none: counts only when the verdict has no "Filed:" or "Not filed:" line.',
		);
		expect(existsSync(join(root, WORKTREE, RECORD))).toBe(false);
	});

	it.each([
		[["--filed", "11=T-238,T-243"]],
		[["--filed", "11=T-238", "--filed", "11=none:comment wording"]],
	])("writes once each finding has a ticket or a reason: %j", (argv) => {
		ticket("T-238");
		ticket("T-243", "queue");

		expect(run(argv, twoOpen)).toBe(0);
		expect(section("Problems")).not.toContain("findings");
	});

	it("remembers what was filed when run again", () => {
		ticket("T-238");
		ticket("T-243");
		run(["--filed", "11=T-238,T-243"], twoOpen);

		expect(run([], twoOpen)).toBe(0);
	});

	it("doesn't count a ticket with no file on the shift's branch", () => {
		ticket("T-238");

		expect(run(["--filed", "11=T-238,T-999"], twoOpen)).toBe(1);
		expect(lines.join("\n")).toContain("T-999, which has no ticket file");
	});

	it.each(["11=none:", "11=banana", "T-238", "11="])(
		"refuses the argument %j",
		(filed) => {
			expect(run(["--filed", filed], twoOpen)).toBe(1);
			expect(lines.join("\n")).toContain("--filed");
		},
	);

	it("counts a merged PR and the plans PR too", () => {
		const code = run([], {
			pulls: [
				pull({
					number: 9,
					head: "chore/shift-1",
					state: "closed",
					mergedAt: "2026-12-24T10:00:00Z",
				}),
				pull({
					number: 11,
					head: "feat/m/t-001-a",
					state: "closed",
					mergedAt: "2026-12-24T10:00:00Z",
				}),
			],
			comments: (n) => noted(`sha${n}`, 1),
		});

		expect(code).toBe(1);
		expect(lines.join("\n")).toContain("PR #9 has 1 open finding");
		expect(lines.join("\n")).toContain("PR #11 has 1 open finding");
	});

	const twoUncounted = {
		pulls: onePr,
		comments: () => [verdict("sha11", "PASS-WITH-NOTES")],
	};

	const saying = (open: number, ...filed: string[]) => ({
		pulls: onePr,
		comments: () => [countedVerdict("sha11", open, ...filed)],
	});

	it.each<[string, string[], string[]]>([
		["the lines alone", ["Filed: T-238", "Not filed: wording"], []],
		["a line and --filed", ["Filed: T-238"], ["--filed", "11=T-243"]],
	])("closes on %s", (_, filed, argv) => {
		ticket("T-238");
		ticket("T-243");

		expect(run(argv, saying(2, ...filed))).toBe(0);
		expect(section("Problems")).not.toContain("findings");
	});

	it("doesn't count a --filed reason beside the verdict's lines", () => {
		const argv = ["--filed", "11=none:comment wording"];

		expect(run(argv, saying(2, "Not filed: wording of a comment"))).toBe(1);
		expect(lines.join("\n")).toContain("2 open findings and 1 ticket");
	});

	it("takes --filed for a verdict whose count can't be read", () => {
		ticket("T-238");

		expect(run(["--filed", "11=T-238"], twoUncounted)).toBe(0);
	});

	it("counts a ticket named in the verdict and in --filed once", () => {
		ticket("T-238");

		expect(run(["--filed", "11=T-238"], saying(2, "Filed: T-238"))).toBe(1);
		expect(lines.join("\n")).toContain("2 open findings and 1 ticket");
	});

	it("refuses a verdict line naming a ticket with no file", () => {
		expect(run([], saying(1, "Filed: T-999"))).toBe(1);
		expect(lines.join("\n")).toContain("T-999, which has no ticket file");
	});

	it.each([
		["with", []],
		["without", ["Filed: T-238"]],
	])("lists a held PR %s an unfiled finding", (_, filed) => {
		ticket("T-238");

		run(["--filed", "11=T-238"], {
			...saying(1, ...filed),
			check: holds(11),
		});

		const unready = filed.length === 0;
		expect(/- Not ready: \S+11 /.test(section("Unfinished"))).toBe(unready);
		expect(forAlex().includes("pull/11")).toBe(!unready);
	});

	it("isn't ready on a verdict's ticket while the issues can't be read", () => {
		run([], {
			...saying(1, "Filed: T-238"),
			ownIssues: () => {
				throw new Error("gh is down");
			},
		});

		expect(section("Unfinished")).toContain("T-238 couldn't be confirmed");
		expect(section("Problems")).toContain("filed tickets weren't checked");
	});

	it("refuses a review with notes that doesn't count them", () => {
		expect(
			run([], {
				pulls: onePr,
				comments: () => [verdict("sha11", "PASS-WITH-NOTES")],
			}),
		).toBe(1);
		expect(lines.join("\n")).toContain('no "Open findings:" line');
	});

	it("writes after the deadline anyway, and lists the gap under Problems", () => {
		const late = { ...twoOpen, now: "2026-12-24T11:00:01.000Z" };

		expect(run([], late)).toBe(0);
		expect(run([], late)).toBe(0);

		expect(
			section("Problems").match(/PR #11 has 2 open findings/g),
		).toHaveLength(1);
	});

	it("says so under Problems when the reviews can't be read", () => {
		expect(
			run([], {
				pulls: onePr,
				comments: () => {
					throw new Error("rate limited");
				},
			}),
		).toBe(0);
		expect(section("Problems")).toContain("PR #11");
	});
});

describe("write-shift-record, For Alex", () => {
	beforeEach(() => {
		put(
			join(root, "Docs/tickets/budget.json"),
			JSON.stringify({
				trialsPassed: true,
				holidayUntil: "2027-01-04T00:00:00Z",
				ticketSource: "files",
				ticketAuthor: "someone",
				modes: { trial: limits, holiday: limits, normal: limits },
			}),
		);
		shiftFile(["T-001", "T-002"]);
		const path = join(root, "tmp/shift.json");
		writeFileSync(
			path,
			readFileSync(path, "utf-8").replace('"trial"', '"holiday"'),
		);
	});

	const pulls = [
		pull({ number: 11, head: "feat/m/t-001-a", title: "T-001: faster search" }),
		pull({ number: 12, head: "feat/m/t-002-b", title: "T-002: new hooks" }),
	];

	it("says plainly when nothing needs him", () => {
		run([], { pulls: [] });

		expect(forAlex()).toBe("## For Alex\n\nNothing needs you.\n");
		expect(lines).toContain("TELL_ALEX: Nothing needs you.");
	});

	it("asks only for what the must-approve list holds, and what was asked", () => {
		put(
			join(root, `${WORKTREE}/Docs/tickets/gated/G-001-trials.md`),
			"# G-001 — Have the trials passed\n",
		);
		run(["--ask", "G-001"], {
			pulls,
			check: holds(12),
		});

		expect(forAlex()).toBe(
			`## For Alex

2 things need you.

1. new hooks (T-002): merge (it waits for your alex-approved label): https://github.com/o/r/pull/12
2. Have the trials passed (G-001)
`,
		);
		expect(section("Unfinished and next command")).toContain(
			"- Not merged yet: https://github.com/o/r/pull/11",
		);
		expect(read().record.mergeOrder).toEqual([]);
	});

	it("asks about the security tickets a shift flagged", () => {
		run(["--security-finding", "900"], { pulls: [] });

		expect(forAlex()).toContain("1 thing needs you.");
		expect(forAlex()).toContain("1 security ticket");
	});
});

describe("write-shift-record, security findings", () => {
	beforeEach(() => shiftFile([]));
	const text = () => readFileSync(join(root, WORKTREE, RECORD), "utf-8");

	it("holds a count of the private tickets, never their numbers", () => {
		run([
			"--security-finding",
			"900",
			"--security-finding",
			"901",
			"--security-finding",
			"900",
		]);

		expect(read().record.securityFinding).toBe(2);
		expect(text()).not.toMatch(/90[01]\b|S-9/);
	});

	it("keeps the count when run again without the flag", () => {
		run(["--security-finding", "900"]);
		run([]);

		expect(read().record.securityFinding).toBe(1);
	});

	it.each([
		["no number", ["--security-finding"]],
		["no number before another flag", ["--security-finding", "--stop", "x"]],
		["a number that is no ticket there", ["--security-finding", "950"]],
	])("refuses %s before the deadline", (_name, argv) => {
		expect(run(argv)).toBe(1);
		expect(lines.join("\n")).toContain("RECORD_FAILED: --security-finding");
		expect(existsSync(join(root, WORKTREE, RECORD))).toBe(false);
	});

	it("writes after the deadline anyway, as unknown and under Problems", () => {
		expect(
			run(["--security-finding"], { now: "2026-12-24T11:30:00.000Z" }),
		).toBe(0);

		expect(read().record.securityFinding).toBeNull();
		expect(section("Problems")).toContain("- Security findings:");
		expect(forAlex()).toContain("security finding");
	});

	it("writes unknown, and still the record, when the repo can't be read", () => {
		const securityTickets = (): ListedIssue[] => {
			throw new Error("gh is down");
		};

		expect(run(["--security-finding", "900"], { securityTickets })).toBe(0);
		expect(read().record.securityFinding).toBeNull();
		expect(section("Problems")).toContain("- Security tickets unknown:");
	});

	it("says so under Problems even with nothing flagged", () => {
		run([], {
			securityTickets: () => {
				throw new Error("gh is down");
			},
		});

		expect(section("Problems")).toContain("- Security tickets unknown:");
	});

	it("records a private ticket's PR and blocked label", () => {
		shiftFile(["S-900", "S-901"]);

		run([], {
			pulls: [pull({ number: 11, head: "fix/m-security/s-900-x" })],
			securityTickets: () => [
				issue(900, { id: "S-900" }),
				issue(901, { id: "S-901", status: "blocked" }),
			],
		});

		expect(read().record.tickets).toMatchObject([
			{ id: "S-900", outcome: "ready", prs: [11] },
			{ id: "S-901", outcome: "blocked" },
		]);
	});

	it("never suggests re-running the scope check for a private ticket's PR", () => {
		shiftFile(["S-900"]);

		run([], {
			pulls: [
				pull({ number: 9, head: "chore/shift-1" }),
				pull({
					number: 11,
					head: "fix/m-security/s-900-x",
					title: "S-900: placeholder",
				}),
			],
		});

		expect(forAlex()).toContain("placeholder (S-900): merge");
		expect(forAlex()).not.toContain("re-run");
	});
});

describe("write-shift-record, the scope line", () => {
	const plans = pull({ number: 9, head: "chore/shift-1", sha: "abc1234ffff" });
	const pulls = [plans, ...onePr];
	const reviewed = (scope: string) => (n: number) =>
		noted(n === 9 ? plans.sha : `sha${n}`, 0, scope);

	beforeEach(() => shiftFile(["T-001"]));

	it("asks for no re-run when the reviewer checked the plan", () => {
		run([], {
			pulls,
			comments: reviewed("Scope: matches the plan at abc1234\n"),
		});

		expect(forAlex()).not.toContain("re-run");
	});

	it("asks for one when the plans moved since", () => {
		run([], {
			pulls,
			comments: reviewed("Scope: matches the plan at 0000000\n"),
			checks: () => checkRuns().map((check, i) => ({ ...check, id: 700 + i })),
		});

		expect(forAlex()).toContain("`gh run rerun --job 702`");
	});
});

describe("write-shift-record, titles", () => {
	const title = () => readFileSync(join(root, "tmp/shift-title"), "utf-8");
	const planned = (id: string) =>
		put(
			join(root, `${WORKTREE}/Docs/tickets/queue/${id}-x.md`),
			`# ${id}\n\n## Plan\n`,
		);

	beforeEach(() => shiftFile([]));

	it("names the plans by their tickets, on the shift's local date", () => {
		// 09:00Z is 02:00 in America/Denver.
		for (const id of ["T-175", "T-182", "T-180"]) planned(id);
		ticket("T-099", "queue");

		expect(run(["--title", "plans"])).toBe(0);

		expect(title()).toBe(
			"Night shift Dec 24: plans for T-175, T-180 and T-182",
		);
		expect(lines).toContain(`SHIFT_TITLE: ${title()}`);
		expect(existsSync(join(root, WORKTREE, RECORD))).toBe(false);
	});

	it("uses the Denver date, not the UTC one", () => {
		const path = join(root, "tmp/shift.json");
		writeFileSync(
			path,
			readFileSync(path, "utf-8").replace(START, "2026-12-25T00:00:49.310Z"),
		);

		run(["--title", "report"]);

		expect(title()).toBe("Night shift Dec 24: report");
	});

	it("names the report's new tickets, not the ones it moved", () => {
		for (let n = 238; n <= 245; n++) ticket(`T-${n}`);
		ticket("T-001", "done");
		put(
			join(root, `${WORKTREE}/Docs/tickets/reports/T-300-x.md`),
			"# report\n",
		);

		run([], { develop: new Map([["Docs/tickets/queue/T-001-x.md", ""]]) });

		expect(title()).toBe(
			"Night shift Dec 24: report and new tickets (T-238 to T-245)",
		);
		expect(lines).toContain(`SHIFT_TITLE: ${title()}`);
	});

	it.each([
		[["T-238"], "(T-238)"],
		[["T-238", "T-239"], "(T-238 and T-239)"],
		[["T-238", "T-240", "T-245"], "(T-238, T-240 and T-245)"],
	])("lists %j as %s", (ids, listed) => {
		for (const id of ids) ticket(id);

		run(["--title", "report"]);

		expect(title()).toContain(`new tickets ${listed}`);
	});

	it("never puts the raw shift id in a title", () => {
		run(["--title", "plans"]);

		expect(title()).not.toContain("shift-1");
	});
});

describe("the routine", () => {
	const routine = readFileSync(
		resolve(__dirname, "../../../Docs/tickets/EXECUTOR_ROUTINE.md"),
		"utf-8",
	);

	it("takes every title and commit message from the script", () => {
		expect(routine).not.toMatch(/(-m|title=)\s*'?"?chore: [^'"]*<shiftId>/);
		expect(routine.match(/-F title=@tmp\/shift-title/g)).toHaveLength(2);
		expect(
			routine.match(/commit [^\n]*-F "\$PWD\/tmp\/shift-title"/g),
		).toHaveLength(2);
	});

	it("is no longer than it was", () => {
		expect(routine.split("\n").length - 1).toBeLessThanOrEqual(112);
		expect(Buffer.byteLength(routine)).toBeLessThanOrEqual(9524);
	});
});

/** Only what the record reads. */
const issue = (issueNumber: number, fields: Partial<ListedIssue> = {}) =>
	({
		id: `T-${issueNumber}`,
		issueNumber,
		title: `Issue ${issueNumber}`,
		state: "open",
		body: "",
		createdAt: "2026-12-24T09:30:00Z",
		...fields,
	}) as ListedIssue;

describe("write-shift-record, with ticketSource issues", () => {
	const title = () => readFileSync(join(root, "tmp/shift-title"), "utf-8");
	const down = (): ListedIssue[] => {
		throw new Error("gh is down");
	};
	beforeEach(() => shiftFile(["T-001", "T-002"]));

	it("records an open status:blocked issue as blocked, not a blocked file", () => {
		put(join(root, `${WORKTREE}/Docs/tickets/blocked/T-002-x.md`), "# T-002");

		run([], {
			ownIssues: () => [
				issue(1, { id: "T-001", status: "blocked" }),
				issue(2, { id: "T-002", status: "blocked", state: "closed" }),
			],
		});

		expect(read().record.tickets).toMatchObject([
			{ id: "T-001", outcome: "blocked" },
			{ id: "T-002", outcome: "no PR" },
		]);
	});

	it("accepts an issue's id in --filed, and not a gate's or a file's", () => {
		ticket("T-500");
		const own = () => [issue(412), issue(413, { gate: "strategy" })];

		expect(
			run(["--filed", "11=T-412,T-413,T-500"], {
				...twoOpen,
				ownIssues: own,
			}),
		).toBe(1);
		expect(lines.join("\n")).toContain("T-413, and there is no such issue");
		expect(lines.join("\n")).toContain("T-500, and there is no such issue");
		expect(lines.join("\n")).not.toContain("T-412, and");

		expect(
			run(["--filed", "11=T-412,T-414"], {
				...twoOpen,
				ownIssues: () => [issue(412), issue(414)],
			}),
		).toBe(0);
	});

	it("names the report's new tickets from the issues opened in the shift", () => {
		put(join(root, `${WORKTREE}/Docs/tickets/plans/T-001.md`), "## Plan\n");

		run([], {
			ownIssues: () => [
				issue(412),
				issue(411, { state: "closed" }),
				issue(300, { createdAt: "2026-12-23T00:00:00Z" }),
				issue(413, { gate: "strategy" }),
				issue(414, { title: "G-070 — a question" }),
			],
		});

		expect(title()).toBe(
			"Night shift Dec 24: report and new tickets (T-411 and T-412)",
		);
	});

	it("names them with --title too, and keeps the plans title to the plans", () => {
		put(join(root, `${WORKTREE}/Docs/tickets/plans/T-007.md`), "## Plan\n");

		run(["--title", "report"], { ownIssues: () => [issue(412)] });
		expect(title()).toBe("Night shift Dec 24: report and new tickets (T-412)");

		run(["--title", "plans"], { ownIssues: () => [issue(412)] });
		expect(title()).toBe("Night shift Dec 24: plans for T-007");
	});

	it.each([
		["without --filed", []],
		["with --filed", ["--filed", "11=T-412,T-413"]],
	])(
		"records no ticket as certain when the issues can't be read, %s",
		(_, argv) => {
			shiftFile(["T-001", "T-002", "T-003"]);
			const code = run(argv, {
				pulls: [
					pull({ number: 11, head: "feat/m/t-001-a", draft: true }),
					pull({
						number: 12,
						head: "feat/m/t-003-c",
						state: "closed",
						mergedAt: "2026-12-24T10:00:00Z",
					}),
				],
				ownIssues: down,
			});

			expect(code).toBe(0);
			expect(read().record.tickets).toMatchObject([
				{ id: "T-001", outcome: "unknown", prs: [11] },
				{ id: "T-002", outcome: "unknown" },
				{ id: "T-003", outcome: "merged" },
			]);
			expect(section("Problems")).toContain("- Blocked tickets unknown:");
			expect(section("Problems").includes("filed tickets weren't")).toBe(
				argv.length > 0,
			);
			expect(lines.join("\n")).toContain("RECORD_WARNING: issues unknown");
			expect(title()).toBe("Night shift Dec 24: report");
		},
	);

	/** As `execFileSync` throws it. */
	const commandFailure = (fields: object) =>
		Object.assign(new Error("Command failed: gh api --jq .body"), {
			status: 1,
			stderr: "",
			...fields,
		});
	const unreadWith = (error: unknown) => {
		run([], {
			ownIssues: () => {
				throw error;
			},
		});
		return section("Problems")
			.split("\n")
			.filter((line) => line.startsWith("- Blocked tickets unknown:"));
	};

	it("reads the issues again, and records that the retry worked", () => {
		let reads = 0;
		run([], {
			ownIssues: () => {
				reads += 1;
				if (reads === 1) down();
				return [issue(1, { id: "T-001", status: "blocked" })];
			},
		});

		expect(reads).toBe(2);
		expect(read().record.tickets).toMatchObject([
			{ id: "T-001", outcome: "blocked" },
			{ id: "T-002", outcome: "no PR" },
		]);
		expect(section("Problems")).toContain(
			"- Issues read on the second try: no reason given; see the shift's output",
		);
		expect(section("Problems")).not.toContain("Blocked tickets unknown");
		expect(lines).toContain(
			"RECORD_WARNING: issues read on the second try: gh is down",
		);
		expect(lines.join("\n")).not.toContain("issues unknown");

		run([], { ownIssues: () => [] });
		expect(section("Problems")).not.toContain("second try");
	});

	it.each([
		[
			"the HTTP status",
			{ stderr: "gh: Server Error (HTTP 502)\nmore\n" },
			"gh: Server Error (HTTP 502)",
		],
		[
			"a timeout, without the query",
			{
				stderr:
					'Get "https://api.github.com/x?per_page=100": i/o timeout\r\nmore',
			},
			'Get "https://api.github.com/x": i/o timeout',
		],
		[
			"no token",
			{
				stderr:
					"bad ghp_abc123 github_pat_1_b https://u:pw@github.com/o\u2028more",
			},
			"bad *** *** https://github.com/o",
		],
		[
			"the time limit, with nothing on stderr",
			{ status: null, signal: "SIGKILL", code: "ETIMEDOUT" },
			"no answer in 60 seconds",
		],
		[
			"the time limit, over what was printed first",
			{ status: null, code: "ETIMEDOUT", stderr: "warning: slow\n" },
			"no answer in 60 seconds",
		],
		[
			"too much output, over what was printed first",
			{ status: null, code: "ENOBUFS", stderr: "warning: big\n" },
			"ENOBUFS",
		],
		["the signal", { status: null, signal: "SIGTERM" }, "stopped by SIGTERM"],
		["the exit status", { status: 4 }, "exit status 4"],
		["the code", { status: null, code: "ENOENT" }, "ENOENT"],
		[
			"none of them",
			{ status: null },
			"no reason given; see the shift's output",
		],
	])("records why after a second failure: %s", (_, fields, reason) => {
		expect(unreadWith(commandFailure(fields))).toEqual([`${UNREAD}${reason}`]);
	});

	it("cuts a long reason to 200 characters and keeps the HTTP status", () => {
		const [line] = unreadWith(
			commandFailure({ stderr: `gh: ${"limit ".repeat(60)}(HTTP 403)` }),
		);
		const reason = line?.slice(UNREAD.length) ?? "";

		expect(reason).toHaveLength(200);
		expect(reason).toMatch(/^gh: limit .* \(HTTP 403\)$/);
	});

	it("passes on no text from an error that isn't a command's", () => {
		expect(unreadWith(new TypeError("Unexpected SECRET"))).toEqual([
			`${UNREAD}no reason given; see the shift's output`,
		]);
	});

	it("gives a fixed text for broken JSON, on a retry too", () => {
		const broken = new SyntaxError("Unexpected token in SECRET");
		expect(unreadWith(broken)).toEqual([
			`${UNREAD}its output wasn't valid JSON`,
		]);

		let reads = 0;
		lines = [];
		run([], {
			ownIssues: () => {
				reads += 1;
				if (reads === 1) throw broken;
				return [];
			},
		});
		expect(lines).toContain(
			"RECORD_WARNING: issues read on the second try: its output wasn't valid JSON",
		);
		expect(lines.join("\n")).not.toContain("SECRET");
	});

	it("drops the unknown line once the issues can be read", () => {
		run([], { ownIssues: down });
		run([], { ownIssues: () => [] });

		expect(section("Problems")).not.toContain("Blocked tickets unknown");
	});
});

describe("write-shift-record, --ask and unlabelled tickets", () => {
	const own = () => [
		issue(1, { title: "T-1: renew the key", status: "owner" }),
		issue(2, { status: "owner", state: "closed" }),
		issue(3, { status: "ready" }),
		issue(4, { title: "G-060 — which way", gate: "strategy" }),
		issue(5, { title: "a question", gate: "design" }),
		issue(6, { gate: "strategy", state: "closed", title: "G-061 — done" }),
		issue(7),
		issue(8),
		issue(9, { state: "closed" }),
		issue(10, { title: "G-062: unlabelled" }),
	];
	const ask = (values: string[], options: Parameters<typeof run>[1] = {}) =>
		run(
			values.flatMap((v) => ["--ask", v]),
			{ ownIssues: own, ...options },
		);
	beforeEach(() => shiftFile([]));

	it("prints the title of a status:owner ticket and of a gate", () => {
		expect(ask(["T-1", "G-060", "#5"]), lines.join("\n")).toBe(0);

		expect(forAlex()).toContain("renew the key (T-1)");
		expect(forAlex()).toContain("which way (G-060)");
		expect(forAlex()).toContain("a question (#5)");
		expect(read().record.asks).toEqual(["T-1", "G-060", "#5"]);
		expect(read().record.needs).toContainEqual({
			pr: null,
			ask: "T-1",
			text: "renew the key (T-1)",
		});
	});

	it.each([
		["free text", "Decide on trials"],
		["a closed ticket", "T-2"],
		["an ordinary ticket", "T-3"],
		["a closed gate", "G-061"],
		["a private ticket", "S-900"],
		["a number that is nothing", "T-99"],
	])("refuses %s, saying to file it first", (_, value) => {
		expect(ask([value])).toBe(1);
		expect(lines.join("\n")).toMatch(
			new RegExp(`RECORD_FAILED: --ask ${value}: .*File it first`),
		);
		expect(existsSync(join(root, WORKTREE, RECORD))).toBe(false);
	});

	it("keeps what it was given once the deadline has passed", () => {
		expect(ask(["Decide on trials"], { now: "2026-12-24T11:30:00.000Z" })).toBe(
			0,
		);
		expect(forAlex()).toContain("Decide on trials (unconfirmed)");
		expect(section("Problems")).toContain(
			"- Asks: Decide on trials is no open gate or status:owner ticket",
		);
	});

	it("takes an id it can't check when the issues are unread, never text", () => {
		const down = () => {
			throw new Error("gh is down");
		};
		expect(ask(["Decide on trials"], { ownIssues: down })).toBe(1);
		expect(ask(["T-1"], { ownIssues: down })).toBe(0);
		expect(forAlex()).toContain("T-1 (unconfirmed)");
		expect(read().record.needs).toContainEqual({
			pr: null,
			ask: "T-1",
			text: "T-1 (unconfirmed)",
			unconfirmed: true,
		});
	});

	it("still asks when run again, after the ticket has closed", () => {
		ask(["T-1"]);
		expect(run([], { ownIssues: () => [] })).toBe(0);
		expect(read().record.needs).toContainEqual({
			pr: null,
			ask: "T-1",
			text: "renew the key (T-1)",
		});
	});

	it("lists the open tickets with no status under Problems, by id", () => {
		run([], { ownIssues: own });
		expect(section("Problems")).toContain("- No status label: T-7, T-8\n");
		run([], { ownIssues: () => [issue(3, { status: "ready" })] });
		expect(section("Problems")).not.toContain("No status label");
	});
});

describe("write-shift-record, the real dependencies", () => {
	const budget = (ticketSource: "files" | "issues") =>
		JSON.stringify({
			trialsPassed: false,
			holidayUntil: "2027-01-04T00:00:00Z",
			ticketSource,
			ticketAuthor: "Alex",
			modes: { trial: limits, holiday: limits, normal: limits },
		});
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ cwd: root, stdio: "pipe" },
		);
	const commit = (ticketSource: "files" | "issues") => {
		put(join(root, "Docs/tickets/budget.json"), budget(ticketSource));
		git("init", "-q");
		git("add", "Docs/tickets/budget.json");
		git("commit", "-qm", "c");
		git("update-ref", "refs/remotes/origin/develop", "HEAD");
	};
	afterEach(() => vi.unstubAllEnvs());

	it("reads only the ticket author's issues", () => {
		commit("issues");
		const raw = (number: number, login: string) => ({
			number,
			title: `T-${number}: x`,
			user: { login },
			labels: [],
			milestone: null,
			state: "open",
			state_reason: null,
			body: "",
			created_at: "2026-12-24T09:30:00Z",
			html_url: "u",
		});
		const responses = join(root, "issues.json");
		put(responses, JSON.stringify([raw(1, "alex"), raw(2, "stranger")]));
		put(join(root, "bin/gh"), `#!/bin/sh\nexec jq -c "$5" "${responses}"\n`);
		chmodSync(join(root, "bin/gh"), 0o755);
		vi.stubEnv("PATH", `${join(root, "bin")}:${process.env.PATH}`);

		expect(
			realDeps(root)
				.ownIssues?.()
				?.map((i) => i.id),
		).toEqual(["T-1"]);
	});

	it("reads the private tickets from the private repo", () => {
		commit("issues");
		put(
			join(root, "bin/gh"),
			`#!/bin/sh\necho "$3" > "${root}/asked"\necho '{"number":900,"title":"placeholder","author":"alex","labels":[],"state":"open","pullRequest":false}'\n`,
		);
		chmodSync(join(root, "bin/gh"), 0o755);
		vi.stubEnv("PATH", `${join(root, "bin")}:${process.env.PATH}`);

		for (const read of [
			realDeps(root).securityTickets,
			factsDeps(root).securityTickets,
		]) {
			expect(read?.()?.map((t) => t.id)).toEqual(["S-900"]);
			expect(readFileSync(join(root, "asked"), "utf-8")).toContain(
				`repos/${SECURITY_REPO}/issues?`,
			);
		}
	});

	it("takes what gh said, twice over, to the morning facts' errors", () => {
		commit("issues");
		put(
			join(root, "bin/gh"),
			`#!/bin/sh\necho >> "${root}/reads"\necho 'gh: Bad credentials (HTTP 401)' >&2\nexit 1\n`,
		);
		chmodSync(join(root, "bin/gh"), 0o755);
		vi.stubEnv("PATH", `${join(root, "bin")}:${process.env.PATH}`);
		shiftFile(["T-001"]);

		run([], { ownIssues: realDeps(root).ownIssues });

		expect(section("Problems")).toContain(
			"- Blocked tickets unknown: the issues couldn't be listed: gh: Bad credentials (HTTP 401)",
		);
		expect(readFileSync(join(root, "reads"), "utf-8")).toBe("\n\n");
		const facts = gatherFacts(
			{
				now: new Date("2026-12-24T14:00:00Z"),
				records: () => [{ path: RECORD, ...read() }],
				pulls: () => [],
				me: () => "alex",
				comments: () => [],
				checks: () => checkRuns(),
				guard: { check: holds(), close: () => {} },
				developFiles: () => [],
				addedTickets: () => [],
				shiftBranches: () => [],
			},
			24,
		);
		expect(facts.errors).toContain(
			"blocked tickets: unknown, shift-1 couldn't list the issues: gh: Bad credentials (HTTP 401)",
		);
	});

	const standIn = (script: string) => {
		put(join(root, "bin/gh"), `#!/bin/sh\n${script}\n`);
		chmodSync(join(root, "bin/gh"), 0o755);
		vi.stubEnv("PATH", `${join(root, "bin")}:${process.env.PATH}`);
	};
	/** The record's Problems and the morning facts' errors, from one stand-in. */
	const bothSay = (
		script: string,
		ownIssues?: () => ListedIssue[] | null,
	): { problems: string; errors: string[] } => {
		commit("issues");
		standIn(script);
		shiftFile(["T-001"]);
		const read = ownIssues ?? realDeps(root).ownIssues;
		expect(run([], { ownIssues: read })).toBe(0);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { errors } = gatherFacts(
			{
				...factsDeps(root),
				now: new Date("2026-12-24T14:00:00Z"),
				records: () => [],
				pulls: () => [],
				me: () => "alex",
				shiftBranches: () => [],
				ownIssues: read,
				securityTickets: read,
			},
			24,
		);
		return { problems: section("Problems"), errors };
	};
	const SECRET = "SECRET TITLE";
	const listed = (fields: object) =>
		JSON.stringify({
			number: 5,
			title: SECRET,
			author: "Alex",
			labels: [],
			milestone: null,
			state: "open",
			stateReason: null,
			body: "SECRET BODY",
			createdAt: "2026-12-24T09:30:00Z",
			url: "u",
			pullRequest: false,
			...fields,
		});

	it.each([
		[
			"two labels of one kind",
			`echo '${listed({ labels: ["priority:SECRET-A", "priority:SECRET-B"] })}'`,
			"issue #5 has more than one priority: label",
		],
		["an exit with no message", "exit 4", "exit status 4"],
		["a signal", "kill -TERM $$", "stopped by SIGTERM"],
		[
			"output that isn't JSON",
			`echo '${SECRET}'`,
			"its output wasn't valid JSON",
		],
	])("says why in both outputs: %s", (_, script, reason) => {
		const { problems, errors } = bothSay(script);

		expect(problems).toContain(`${UNREAD}${reason}\n`);
		expect(errors).toContain(
			`strategy docs: ${reason.replace("; see the shift's output", "")}`,
		);
		expect(`${problems}${errors.join()}${lines.join()}`).not.toContain(
			"SECRET",
		);
	});

	it("limits a command by default, and stops one that ignores SIGTERM", () => {
		expect(() => commandLines(root)("false", [])).toThrow(
			expect.objectContaining({ timeoutMs: COMMAND_TIMEOUT_MS }),
		);
		const started = Date.now();
		expect(() =>
			commandLines(root, 500)("sh", ["-c", "trap '' TERM; exec sleep 4"]),
		).toThrow(/ETIMEDOUT/);
		expect(Date.now() - started).toBeLessThan(3000);
	});

	it("records a read that failed once and then worked", () => {
		const { problems, errors } = bothSay(
			`[ -e "${root}/once" ] || { touch "${root}/once"; echo 'gh: Server Error (HTTP 502)' >&2; exit 1; }`,
		);

		expect(problems).toContain(
			"- Issues read on the second try: gh: Server Error (HTTP 502)\n",
		);
		expect(problems).not.toContain("Blocked tickets unknown");
		expect(errors).toEqual([]);
	});

	it("stops a call that hangs, and still writes the record", () => {
		const { problems, errors } = bothSay(
			"echo warning >&2; exec sleep 30",
			() => {
				commandLines(root, 500)("gh", ["api", "user"]);
				return [];
			},
		);

		expect(problems).toContain(`${UNREAD}no answer in 0.5 seconds\n`);
		expect(errors).toContain("strategy docs: no answer in 0.5 seconds");
	});

	it("stays with the files when develop's budget.json can't be read", () => {
		// No origin/develop here, and the checkout says files.
		expect(realDeps(root).ownIssues?.()).toBeNull();
	});

	it("says it couldn't read them when the checkout says issues", () => {
		put(join(root, "Docs/tickets/budget.json"), budget("issues"));

		expect(() => realDeps(root).ownIssues?.()).toThrow(/origin\/develop/);
	});
});

describe("the merge ledger", () => {
	it("records a branch whose ticket id is an issue number", () => {
		const workflow = readFileSync(
			resolve(__dirname, "../../../.github/workflows/ticket-status-ledger.yml"),
			"utf-8",
		);
		const [, pattern] = workflow.match(/"\$BRANCH" =~ (\S+) \]\]/) ?? [];
		expect(pattern).toBeDefined();

		const id = execFileSync(
			"bash",
			[
				"-c",
				`[[ "$1" =~ ${pattern} ]] && echo "T-\${BASH_REMATCH[2]}"`,
				"bash",
				"feat/m-x/t-412-slug",
			],
			{ encoding: "utf-8" },
		);

		expect(id.trim()).toBe("T-412");
	});
});
