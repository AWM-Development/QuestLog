import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	type GateGuardDeps,
	parseBlockedOn,
	parseGatedOn,
	runGateGuard,
} from "./gate-guard.js";
import type { IssueTicket } from "./issues.js";

function deps(overrides: Partial<GateGuardDeps>): GateGuardDeps {
	return {
		listChangedFiles: () => [],
		readFile: () => null,
		listDir: () => [],
		...overrides,
	};
}

describe("parseGatedOn", () => {
	it("extracts the gate id from a Gated on: line", () => {
		expect(
			parseGatedOn("Priority: P1\n\nGated on: G-017 — must be resolved\n"),
		).toBe("G-017");
	});

	it("returns null when there is no Gated on: line", () => {
		expect(parseGatedOn("Priority: P1\n\nBranch: feat/x\n")).toBeNull();
	});
});

describe("parseBlockedOn", () => {
	it("extracts every ticket id from a Blocked on: line", () => {
		expect(
			parseBlockedOn(
				"Priority: P1\n\nBlocked on: T-054, T-055 — must be merged\n",
			),
		).toEqual(["T-054", "T-055"]);
	});

	it("returns an empty array when there is no Blocked on: line", () => {
		expect(parseBlockedOn("Priority: P1\n\nBranch: feat/x\n")).toEqual([]);
	});
});

describe("runGateGuard", () => {
	it("passes when no ticket files changed", () => {
		const result = runGateGuard(deps({}));
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
	});

	it("fails a synthetic PR diff introducing a queue/ ticket with an unresolved Gated on:", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/queue/T-200-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/queue/T-200-example.md"
						? "Priority: P1\n\nGated on: G-099 — must be resolved via /ungate first\n"
						: null,
				listDir: (path) =>
					path === "Docs/tickets/gated" ? ["G-099-example.md"] : [],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]?.message).toMatch(/G-099/);
	});

	it("passes a backlog/ ticket carrying an unresolved Gated on: — its designed resting state (GATE_SPEC.md)", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/backlog/T-200-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/backlog/T-200-example.md"
						? "Priority: P1\n\nGated on: G-099 — must be resolved via /ungate first\n"
						: null,
				listDir: (path) =>
					path === "Docs/tickets/gated" ? ["G-099-example.md"] : [],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
	});

	it("passes the same ticket once its Gated on: line is removed as part of the diff", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/queue/T-200-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/queue/T-200-example.md"
						? "Priority: P1\n\nBranch: feat/x\n"
						: null,
				listDir: (path) =>
					path === "Docs/tickets/gated" ? ["G-099-example.md"] : [],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("fails a synthetic PR diff naming a Blocked on: ticket with no file in done/, in queue/", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/queue/T-201-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/queue/T-201-example.md"
						? "Priority: P1\n\nBlocked on: T-999 — must be merged into develop first\n"
						: null,
				listDir: () => [],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toHaveLength(1);
		expect(result.failures[0]?.message).toMatch(/T-999/);
	});

	it("fails an in-progress/ ticket naming an unmet Blocked on: — the invariant still holds past backlog/", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/in-progress/T-201-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/in-progress/T-201-example.md"
						? "Priority: P1\n\nBlocked on: T-999 — must be merged into develop first\n"
						: null,
				listDir: () => [],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures).toHaveLength(1);
	});

	it("passes a newly-drafted backlog/ ticket carrying an unmet Blocked on: — this is ticket-writer's normal output (TICKET_SPEC.md Lifecycle)", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/backlog/T-201-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/backlog/T-201-example.md"
						? "Priority: P1\n\nBlocked on: T-999 — must be merged into develop first\n"
						: null,
				listDir: () => [],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
	});

	it("passes a Blocked on: line naming a real ticket id already in done/", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/backlog/T-201-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/backlog/T-201-example.md"
						? "Priority: P1\n\nBlocked on: T-080 — must be merged into develop first\n"
						: null,
				listDir: (path) =>
					path === "Docs/tickets/done" ? ["T-080-some-ticket.md"] : [],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
	});

	it("warns (not fails) on a Gated on: reference already moved to gated/resolved/", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/backlog/T-202-example.md"],
				readFile: (path) =>
					path === "Docs/tickets/backlog/T-202-example.md"
						? "Priority: P1\n\nGated on: G-020 — must be resolved via /ungate first\n"
						: null,
				listDir: (path) =>
					path === "Docs/tickets/gated/resolved" ? ["G-020-resolved.md"] : [],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
		expect(result.warnings).toHaveLength(1);
		expect(result.warnings[0]?.message).toMatch(/G-020/);
	});

	it("ignores non-ticket files in the diff", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["packages/ci/src/gate-guard.ts"],
			}),
		);
		expect(result.ok).toBe(true);
	});

	it("skips a changed ticket path whose file was deleted in the diff", () => {
		const result = runGateGuard(
			deps({
				listChangedFiles: () => ["Docs/tickets/queue/T-203-example.md"],
				readFile: () => null,
			}),
		);
		expect(result.ok).toBe(true);
	});
});

describe("runGateGuard with tickets on GitHub", () => {
	const issue = (fields: Partial<IssueTicket> = {}): IssueTicket => ({
		id: "T-200",
		issueNumber: 200,
		title: "T-200: example",
		author: "Alex",
		priority: undefined,
		tier: undefined,
		model: undefined,
		status: "ready",
		gate: undefined,
		milestone: undefined,
		body: "",
		state: "open",
		stateReason: null,
		...fields,
	});
	const other = (fields: Partial<IssueTicket> = {}) =>
		issue({ author: "stranger", issueNumber: 900, ...fields });
	const blocker = (fields: Partial<IssueTicket> = {}) =>
		issue({ id: "T-100", issueNumber: 100, state: "closed", ...fields });
	const run = (
		issues: IssueTicket[],
		blockers: string[] = [],
		overrides: Partial<GateGuardDeps> = {},
	) =>
		runGateGuard(
			deps({
				ticketConfig: () => ({
					ticketSource: "issues",
					ticketAuthor: "alex",
				}),
				headBranch: "feat/m-pipeline/t-200-example",
				listIssues: () => issues,
				listBlockers: (n) => (n === 200 ? blockers : []),
				...overrides,
			}),
		);
	const messages = (result: ReturnType<typeof runGateGuard>) =>
		result.failures.map((f) => f.message).join("\n");

	it("passes a ready ticket with its blockers closed", () => {
		expect(run([issue(), blocker()], ["T-100"]).ok).toBe(true);
	});

	it("asks for the ticket author's bodies only", () => {
		const asked: string[] = [];
		run([], [], {
			listIssues: (bodiesBy) => {
				asked.push(bodiesBy);
				return [issue()];
			},
		});
		expect(asked).toEqual(["alex"]);
	});

	it.each([
		["no issue at all", []],
		["only another login's issue", [other()]],
	])("fails a ticket with %s", (_, issues) => {
		expect(messages(run(issues))).toMatch(/no issue/);
	});

	it("fails a gated issue", () => {
		expect(messages(run([issue({ status: "gated" })]))).toMatch(/status:gated/);
	});

	it("is not failed by another login's gated issue of the same number", () => {
		expect(run([issue(), other({ status: "gated" })]).ok).toBe(true);
	});

	it.each([
		["the ticket author's", blocker({ state: "open" })],
		["another login's", blocker({ state: "open", author: "stranger" })],
	])("fails on an open blocker that is %s", (_, open) => {
		expect(messages(run([issue(), open], ["T-100"]))).toMatch(/T-100/);
	});

	it("keeps a closed blocker closed when another login reuses its number", () => {
		const reused = blocker({ author: "stranger", state: "open" });
		expect(run([issue(), blocker(), reused], ["T-100"]).ok).toBe(true);
	});

	it("fails on a blocker it can't find", () => {
		expect(messages(run([issue()], ["T-100"]))).toMatch(/T-100/);
	});

	it.each(["listIssues", "listBlockers"] as const)(
		"fails when %s fails",
		(lookup) => {
			const result = run([issue()], [], {
				[lookup]: () => {
					throw new Error("HTTP 502");
				},
			});
			expect(messages(result)).toContain("HTTP 502");
		},
	);

	it("passes a branch that names no ticket, without a lookup", () => {
		const result = run([], [], {
			headBranch: "chore/plans",
			listIssues: () => {
				throw new Error("looked up");
			},
		});
		expect(result.ok).toBe(true);
	});

	it("passes a private ticket's branch, without a lookup", () => {
		const result = run([], [], {
			headBranch: "fix/m-security/s-900-x",
			listIssues: () => {
				throw new Error("looked up");
			},
		});
		expect(result.ok).toBe(true);
	});

	it("fails when it isn't told the head branch", () => {
		expect(messages(run([issue()], [], { headBranch: "" }))).toMatch(
			/head branch/,
		);
	});
});

describe("gate-guard CLI against a real git repo", () => {
	let repo = "";
	afterEach(() => rmSync(repo, { recursive: true, force: true }));

	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: repo, stdio: "pipe" },
		);

	it("reads a ticket whose name is not ASCII", () => {
		repo = mkdtempSync(join(tmpdir(), "gate-guard-"));
		git("init", "-q");
		git("commit", "-qm", "base", "--allow-empty");
		git("branch", "base");
		mkdirSync(join(repo, "Docs/tickets/queue"), { recursive: true });
		writeFileSync(
			join(repo, "Docs/tickets/queue/T-999-caf\u00e9.md"),
			"Blocked on: T-998\n",
		);
		git("add", "-A");
		git("commit", "-qm", "head");

		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "gate-guard.ts"), "base"],
			{ encoding: "utf-8", env: { ...process.env, GUARD_REPO_ROOT: repo } },
		);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("Blocked on: T-998");
	}, 30_000);

	it("reads this PR's issue from GitHub when the base branch says so", () => {
		repo = mkdtempSync(join(tmpdir(), "gate-guard-"));
		const budget = JSON.parse(
			readFileSync(
				resolve(__dirname, "../../../Docs/tickets/budget.json"),
				"utf-8",
			),
		);
		mkdirSync(join(repo, "Docs/tickets"), { recursive: true });
		writeFileSync(
			join(repo, "Docs/tickets/budget.json"),
			JSON.stringify({
				...budget,
				ticketSource: "issues",
				ticketAuthor: "Alex",
			}),
		);
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "base");
		git("branch", "base");
		// HEAD says otherwise, so only the base's setting can reach GitHub.
		writeFileSync(
			join(repo, "Docs/tickets/budget.json"),
			JSON.stringify({ ...budget, ticketSource: "files" }),
		);
		git("commit", "-qam", "head");
		// A stand-in `gh` that records its arguments and returns one gated issue,
		// blocked by another login's issue whose title claims a ticket id.
		const bin = join(repo, ".git/stub-bin");
		mkdirSync(bin);
		writeFileSync(
			join(bin, "gh"),
			`#!/bin/bash
echo "$@" >> "${bin}/calls"
case "$*" in
  *blocked_by*) echo '{"number":7,"title":"T-001: y","author":"stranger"}'; exit 0 ;;
esac
echo '{"number":5,"title":"T-200: x","author":"alex","labels":["status:gated"],"state":"open","body":"","pullRequest":false}'
`,
		);
		chmodSync(join(bin, "gh"), 0o755);

		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "gate-guard.ts"), "base", "feat/m/t-200-x"],
			{
				encoding: "utf-8",
				env: {
					...process.env,
					GUARD_REPO_ROOT: repo,
					PATH: `${bin}:${process.env.PATH}`,
				},
			},
		);

		expect(result.stderr).toContain("status:gated");
		expect(result.stderr).toContain("blocked by T-7");
		expect(result.status).toBe(1);
		// Only the ticket author's issue bodies are downloaded.
		expect(readFileSync(join(bin, "calls"), "utf-8")).toContain('== "alex"');
	}, 30_000);
});
