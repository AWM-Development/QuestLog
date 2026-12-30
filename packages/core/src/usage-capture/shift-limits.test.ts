import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
// Spawns the real hook on every test.
import "../../../ci/src/test-setup.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeTrialBudget } from "./test-helpers.js";

const repo = resolve(__dirname, "../../../..");
const hook = join(repo, ".claude/hooks/shift-limits.sh");
const SESSION = "shift-session";

let root: string;
let home: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "shift-limits-"));
	home = mkdtempSync(join(tmpdir(), "shift-home-"));
	mkdirSync(join(root, "tmp"));
	mkdirSync(join(root, "Docs/tickets"), { recursive: true });
	writeTrialBudget(root);
	developCheckout();
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(home, { recursive: true, force: true });
});

const git = (...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
		{ cwd: root, encoding: "utf-8" },
	);

const CONTROLLED = [
	"scripts/shift-record.sh",
	"packages/ci/src/write-shift-record.ts",
	"packages/core/src/usage-capture/shift-file.ts",
];

function write(path: string, content: string) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), content);
}

/** A checkout at develop, holding what the record script runs. */
function developCheckout() {
	git("init", "-q", "-b", "develop");
	for (const path of CONTROLLED) write(path, "develop\n");
	git("add", ...CONTROLLED);
	git("commit", "-qm", "develop");
	git("update-ref", "refs/remotes/origin/develop", "HEAD");
}

const minutesAgo = (minutes: number) =>
	new Date(Date.now() - minutes * 60_000).toISOString();

function startShift(minute: number, extra: Record<string, unknown> = {}) {
	writeFileSync(
		join(root, "tmp/shift.json"),
		JSON.stringify({
			shiftId: "s1",
			sessionId: SESSION,
			startedAt: minutesAgo(minute),
			deadline: minutesAgo(minute - 120),
			mode: "trial",
			ticketsStarted: [],
			...extra,
		}),
	);
	// A running session always has a transcript; the budget check needs one.
	spend(0);
}

function spend(outputTokens: number) {
	const dir = join(home, ".claude/projects/p");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${SESSION}.jsonl`),
		`${JSON.stringify({
			type: "assistant",
			timestamp: new Date().toISOString(),
			message: {
				id: "m1",
				model: "claude-sonnet-5-6",
				usage: { output_tokens: outputTokens },
			},
		})}\n`,
	);
}

function send(
	payload: Record<string, unknown>,
	projectDir = root,
	env: Record<string, string> = {},
) {
	const result = spawnSync(hook, {
		input: JSON.stringify({
			session_id: SESSION,
			cwd: projectDir,
			hook_event_name: "PreToolUse",
			...payload,
		}),
		encoding: "utf-8",
		env: {
			...process.env,
			HOME: home,
			CLAUDE_PROJECT_DIR: projectDir,
			...env,
		},
	});
	return { status: result.status, stderr: result.stderr };
}

let calls = 0;
const tool = (
	tool_name: string,
	tool_input: Record<string, unknown> = {},
	extra: Record<string, unknown> = {},
) =>
	send({
		tool_name,
		tool_input,
		tool_use_id: `toolu_${calls++}`,
		...extra,
	});

const pinDir = () => join(home, ".claude/questlog-shift");

/** A shift the hook has not seen, so nothing pinned from an earlier one applies. */
function restartShift(minute: number) {
	rmSync(pinDir(), { recursive: true, force: true });
	startShift(minute);
}

const launch = (subagent_type = "general-purpose") =>
	tool("Agent", { subagent_type, prompt: "p", description: "d" });
const edit = (path: string) =>
	tool("Edit", { file_path: join(root, path), old_string: "a" });
const bash = (command: string) => tool("Bash", { command });
const event = (
	hook_event_name: string,
	agent_id: string,
	agent_type = "general-purpose",
) => send({ hook_event_name, agent_id, agent_type });

describe("shift-limits hook without a shift file", () => {
	it.each(["Agent", "Edit", "Bash", "SendMessage"])("allows %s", (name) => {
		expect(tool(name, { command: "git commit -m x" })).toEqual({
			status: 0,
			stderr: "",
		});
	});

	it("writes nothing", () => {
		launch();
		expect(existsSync(join(root, "tmp/shift-lanes.json"))).toBe(false);
	});
});

describe("new agent launches", () => {
	it("are allowed at minute 84, by either tool name", () => {
		startShift(84);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		event("SubagentStop", "a1");
		expect(tool("Task", { subagent_type: "Explore" }).status).toBe(0);
	});

	it("are denied from minute 85, except a reviewer", () => {
		startShift(85);
		const denied = launch();
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("minute 85 passed: no new work");
		expect(launch("reviewer").status).toBe(0);
	});

	it("still allow a reviewer at minute 104 but not at 105", () => {
		startShift(104);
		expect(launch("reviewer").status).toBe(0);
		event("SubagentStart", "a1", "reviewer");
		event("SubagentStop", "a1", "reviewer");
		restartShift(105);
		const denied = launch("reviewer");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("minute 105");
	});

	it("are all denied at the spend cap", () => {
		startShift(10);
		spend(2_000_000);
		for (const type of ["general-purpose", "reviewer"]) {
			const denied = launch(type);
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("USD");
		}
	});

	it("allow only a reviewer at the ticket cap", () => {
		startShift(10, { ticketsStarted: ["a", "b", "c", "d"] });
		const denied = launch();
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("4 of 4 tickets");
		expect(launch("reviewer").status).toBe(0);
	});

	const capped = { ticketsStarted: ["a", "b", "c", "d"] };

	it("allow a planner at the ticket cap, as a plan may still need fixing", () => {
		startShift(10, capped);
		expect(launch("general-purpose").stderr).toContain("4 of 4 tickets");
		expect(launch("planner")).toEqual({ status: 0, stderr: "" });
	});

	it("refuse a planner for the spend cap, a full lane or minute 85", () => {
		startShift(10);
		spend(20_000_000);
		expect(launch("planner").stderr).toContain("USD");
		restartShift(86);
		rmSync(join(root, "tmp/budget-cache.json"), { force: true });
		expect(launch("planner").stderr).toContain("minute 85");
	});

	it("refuse a planner when the lanes are full", () => {
		startShift(10, capped);
		expect(launch("reviewer").status).toBe(0);
		event("SubagentStart", "r1", "reviewer");
		expect(launch("planner").stderr).toContain("lanes full");
	});

	it("are denied when the budget can't be read", () => {
		startShift(10);
		writeFileSync(join(root, "Docs/tickets/budget.json"), "{");
		const denied = launch("reviewer");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("budget can't be read");
	});

	it("reuse the budget result for a short while", () => {
		startShift(10);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		event("SubagentStop", "a1");
		spend(2_000_000);
		expect(launch().status).toBe(0);
	});
});

describe("the last ticket of a shift", () => {
	const recorded = Array.from({ length: 8 }, (_, i) => `T-${i + 1}`);
	const last = "T-8";

	beforeEach(() => {
		const path = join(root, "Docs/tickets/budget.json");
		const config = JSON.parse(readFileSync(path, "utf-8"));
		config.trialsPassed = true;
		config.holidayUntil = "2099-01-01T00:00:00Z";
		config.modes.holiday.ticketCap = recorded.length;
		writeFileSync(path, JSON.stringify(config));
		startShift(10, { ticketsStarted: recorded });
	});

	const call = (
		id: string,
		prompt = `Ticket ${id}: git show x`,
		subagent_type = "implementer",
	) => ({
		tool_name: "Agent",
		tool_use_id: `toolu_${calls++}`,
		tool_input: { subagent_type, prompt },
	});
	const implement = (...args: Parameters<typeof call>) => send(call(...args));
	const refused = (result: ReturnType<typeof send>) => {
		expect(result.status).toBe(2);
		expect(result.stderr).toContain("8 of 8 tickets");
	};
	const ran = (agentId: string) => {
		event("SubagentStart", agentId, "implementer");
		event("SubagentStop", agentId, "implementer");
	};
	const lanesFile = () => join(root, "tmp/shift-lanes.json");
	const editLanes = (change: (state: Record<string, unknown>) => void) => {
		const state = JSON.parse(readFileSync(lanesFile(), "utf-8"));
		change(state);
		writeFileSync(lanesFile(), JSON.stringify(state));
	};

	it("launches its implementer once", () => {
		expect(implement(last).status).toBe(0);
		refused(implement(last));
		ran("a1");
		refused(implement(last));
	});

	it.each([
		["a ticket not recorded", call("T-9")],
		["no ticket line", call(last, "Fix T-8: now")],
		["a ticket line further down", call(last, "Go.\nTicket T-8: x")],
		["another agent type", call(last, undefined, "general-purpose")],
	])("refuses %s", (_why, launchCall) => {
		refused(send(launchCall));
	});

	it("still launches a reviewer", () => {
		expect(launch("reviewer").status).toBe(0);
		event("SubagentStart", "r1", "reviewer");
		event("SubagentStop", "r1", "reviewer");
		expect(tool("Task", { subagent_type: "reviewer" }).status).toBe(0);
	});

	it.each(["Workflow", "RemoteTrigger", "mcp__ccd_session__start_session"])(
		"gives %s neither exception",
		(tool_name) => {
			refused(send({ ...call(last), tool_name }));
			refused(tool(tool_name, { subagent_type: "reviewer" }));
		},
	);

	it("keeps the lane limit", () => {
		for (const id of ["r1", "r2"]) {
			expect(launch("reviewer").status).toBe(0);
			event("SubagentStart", id, "reviewer");
		}
		const denied = implement(last);
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("lanes full (2 of 2");
	});

	it("stops at minute 85", () => {
		startShift(85, { ticketsStarted: recorded });
		const denied = implement(last);
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("minute 85 passed");
	});

	it("can repeat a launch that never started", () => {
		expect(implement(last).status).toBe(0);
		editLanes((state) => {
			for (const p of Object.values(
				state.pending as Record<string, { at: number }>,
			)) {
				p.at -= 3 * 60_000;
			}
		});
		expect(implement(last).status).toBe(0);
	});

	it("can repeat a launch that failed", () => {
		const failed = call(last);
		expect(send(failed).status).toBe(0);
		send({ ...failed, hook_event_name: "PostToolUseFailure" });
		expect(implement(last).status).toBe(0);
	});

	it("counts a launch whose result arrives before its start", () => {
		const launched = call(last);
		expect(send(launched).status).toBe(0);
		send({
			...launched,
			hook_event_name: "PostToolUse",
			tool_response: { status: "async_launched", agentId: "a1" },
		});
		refused(implement(last));
	});

	it("remembers a launch made below the cap", () => {
		startShift(10, { ticketsStarted: ["T-1"] });
		expect(implement("T-1").status).toBe(0);
		ran("a1");
		startShift(10, { ticketsStarted: recorded });
		refused(implement("T-1"));
		expect(implement(last).status).toBe(0);
	});

	it("reads a lanes file without launches as none", () => {
		writeFileSync(
			lanesFile(),
			JSON.stringify({
				shiftId: "s1",
				running: {},
				pending: {},
				seen: [],
				names: {},
			}),
		);
		expect(implement(last).status).toBe(0);
	});

	it("refuses a ticket listed past the cap", () => {
		startShift(10, { ticketsStarted: [...recorded, "T-9"] });
		const denied = implement("T-9");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("9 of 8 tickets");
	});

	it("is refused at the spend cap, like every other launch", () => {
		spend(4_000_000);
		for (const denied of [
			implement(last),
			implement("T-9"),
			launch("reviewer"),
			launch(),
		]) {
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("USD");
		}
	});
});

describe("lanes", () => {
	it("deny a launch when full and allow it once freed", () => {
		startShift(10);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		const denied = launch("reviewer");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("lanes full (1 of 1");
		event("SubagentStop", "a1");
		expect(launch().status).toBe(0);
	});

	it("count a launch that has not started yet", () => {
		startShift(10);
		expect(launch().status).toBe(0);
		expect(launch().status).toBe(2);
	});

	it("follow the mode's lane count", () => {
		const path = join(root, "Docs/tickets/budget.json");
		const config = JSON.parse(readFileSync(path, "utf-8"));
		config.trialsPassed = true;
		config.holidayUntil = "2099-01-01T00:00:00Z";
		writeFileSync(path, JSON.stringify(config));
		startShift(10);
		expect([launch(), launch(), launch()].map((r) => r.status)).toEqual([
			0, 0, 2,
		]);
	});

	it("free a launch that failed", () => {
		startShift(10);
		const call = { tool_name: "Agent", tool_use_id: "t1", tool_input: {} };
		expect(send(call).status).toBe(0);
		send({ ...call, hook_event_name: "PostToolUseFailure" });
		expect(launch().status).toBe(0);
	});

	it("free an agent whose foreground call completed without a stop event", () => {
		startShift(10);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		send({
			hook_event_name: "PostToolUse",
			tool_name: "Agent",
			tool_use_id: "t",
			tool_response: { status: "completed", agentId: "a1" },
		});
		expect(launch().status).toBe(0);
	});

	it.each([
		[29, 2],
		[31, 0],
	])("after %i silent minutes, a launch exits %i", (silent, status) => {
		startShift(30);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		const path = join(root, "tmp/shift-lanes.json");
		const state = JSON.parse(readFileSync(path, "utf-8"));
		state.running.a1 = Date.now() - silent * 60_000;
		writeFileSync(path, JSON.stringify(state));
		expect(launch().status).toBe(status);
	});

	it("count a default-agent launch whatever type it starts as", () => {
		startShift(10);
		expect(tool("Agent", { prompt: "p" }).status).toBe(0);
		event("SubagentStart", "a1", "claude");
		event("SubagentStop", "a1", "claude");
		expect(launch().status).toBe(0);
	});

	it("ignore an agent Claude Code started on its own", () => {
		startShift(10);
		event("SubagentStart", "warmup", "Explore");
		expect(launch("general-purpose").status).toBe(0);
	});

	it("count a resumed or unannounced agent once it makes a tool call", () => {
		startShift(10);
		tool("Read", {}, { agent_id: "a9", agent_type: "general-purpose" });
		expect(launch().status).toBe(2);
	});
});

describe("continuing an agent", () => {
	const message = (to: string) => tool("SendMessage", { to, message: "m" });
	const ran = (id: string) => {
		expect(launch().status).toBe(0);
		event("SubagentStart", id);
		event("SubagentStop", id);
	};

	it.each([
		[104, 0],
		[105, 2],
	])("at minute %i exits %i", (minute, status) => {
		startShift(minute);
		expect(message("a1").status).toBe(status);
	});

	it("is denied at the spend cap", () => {
		startShift(10);
		spend(2_000_000);
		const denied = message("a1");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("USD");
	});

	it("is denied when the budget can't be read", () => {
		startShift(10);
		writeFileSync(join(root, "Docs/tickets/budget.json"), "{");
		expect(message("a1").stderr).toContain("budget can't be read");
	});

	it("is allowed under the ticket cap alone", () => {
		startShift(10, { ticketsStarted: ["a", "b", "c", "d"] });
		expect(message("a1").status).toBe(0);
	});

	it("needs a free lane to wake a stopped agent", () => {
		startShift(10);
		ran("a1");
		expect(launch().status).toBe(0);
		event("SubagentStart", "a2");
		const denied = message("a1");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("lanes full");
	});

	it("needs no lane for an agent already running, by id or name", () => {
		startShift(10);
		expect(launch().status).toBe(0);
		event("SubagentStart", "a1");
		send({
			hook_event_name: "PostToolUse",
			tool_name: "Agent",
			tool_use_id: "t",
			tool_input: { name: "builder" },
			tool_response: { status: "async_launched", agentId: "a1" },
		});
		expect(message("a1").status).toBe(0);
		expect(message("builder").status).toBe(0);
	});

	it("takes a lane when it wakes one, and gives it back", () => {
		startShift(10);
		ran("a1");
		expect(message("a1").status).toBe(0);
		expect(launch().status).toBe(2);
		event("SubagentStart", "a1");
		expect(launch().status).toBe(2);
		event("SubagentStop", "a1");
		expect(launch().status).toBe(0);
	});

	it("leaves a subagent's message to the main session alone", () => {
		startShift(110);
		expect(message("main").status).toBe(0);
	});
});

describe("other tools that start agents", () => {
	it.each(["Workflow", "RemoteTrigger", "mcp__ccd_session__start_session"])(
		"%s is a launch",
		(name) => {
			startShift(85);
			const denied = tool(name);
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("minute 85 passed");
		},
	);
});

describe("file edits", () => {
	it("are allowed at minute 104", () => {
		startShift(104);
		expect(edit("packages/core/src/a.ts").status).toBe(0);
		expect(bash("git commit -m x && sed -i '' s/a/b/ a.ts > b").status).toBe(0);
	});

	it.each(["Edit", "Write", "NotebookEdit"])(
		"deny %s of code at minute 105",
		(name) => {
			startShift(105);
			const path = join(root, "packages/core/src/a.ts");
			const denied = tool(name, {
				[name === "NotebookEdit" ? "notebook_path" : "file_path"]: path,
			});
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("minute 105 passed: no code edits");
		},
	);

	it.each([
		"tmp/shift.json",
		"tmp/handoff/T-1.md",
		"Docs/tickets/shift-records/s1.md",
		"tmp/worktrees/T-1/Docs/tickets/shift-records/s1.md",
	])("allow %s at minute 105", (path) => {
		startShift(105);
		expect(edit(path).status).toBe(0);
	});

	it("do not let a dot-dot path out of the allowed list", () => {
		startShift(105);
		expect(edit("tmp/handoff/../../a.ts").status).toBe(2);
		expect(tool("Write", { file_path: "/etc/x" }).status).toBe(2);
	});
});

describe("shell commands from minute 105", () => {
	beforeEach(() => startShift(105));

	it.each([
		"sed -i '' s/a/b/ a.ts",
		"sed -Ei.bak s/a/b/ a.ts",
		"echo x > a.ts",
		"cat <<'EOF' >> a.ts\nx\nEOF",
		"echo x | tee a.ts",
		"git apply fix.patch",
	])("deny %s", (command) => {
		expect(bash(command).status).toBe(2);
	});

	it.each([
		"git add -A && git commit -m wip",
		"git commit -am wip",
		"git push origin HEAD:refs/heads/x",
		"gh pr edit 1 --body 'stopped > see notes'",
		"gh pr comment 1 --body \"$(cat <<'EOF'\nsed -i a.ts > b\nEOF\n)\"",
		"git status --porcelain && grep -r 'a > b' . 2>/dev/null",
		"pnpm test 2>&1 | tail -5",
		"echo x > /dev/null",
		"echo x > tmp/handoff/n.md",
	])("allow %s", (command) => {
		expect(bash(command).status).toBe(0);
	});
});

describe("saving work just after the deadline", () => {
	it.each(["git add -A", "git commit -am wip", "git push"])(
		"allows %s for 5 minutes",
		(command) => {
			startShift(124);
			expect(bash(command).status).toBe(0);
		},
	);

	it.each(["git add -A", "git commit -am wip"])(
		"denies %s after that",
		(command) => {
			startShift(126);
			const denied = bash(command);
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("deadline");
			expect(bash("git push").status).toBe(0);
		},
	);
});

describe("past the deadline", () => {
	beforeEach(() => startShift(121));

	it.each([
		["Read", {}],
		["Grep", {}],
		["SubagentHandback", { message: "m" }],
		["mcp__github__get_pull_request", {}],
		["Write", { file_path: "Docs/tickets/shift-records/s1.md" }],
		["Bash", { command: "git push -u origin x" }],
		["Bash", { command: "git log --oneline | head -3" }],
		["Bash", { command: "gh pr view 1 --json state" }],
		["Bash", { command: "rm -f tmp/shift.json" }],
		["Bash", { command: "bash scripts/shift-record.sh --stop 'out of time'" }],
		[
			"Bash",
			{ command: "cat <<'EOF' > Docs/tickets/shift-records/s1.md\nx\nEOF" },
		],
	])("allows %s %o", (name, input) => {
		expect(tool(name, input).status).toBe(0);
	});

	it.each([
		["Agent", { subagent_type: "reviewer" }],
		["SendMessage", {}],
		["Edit", { file_path: "a.ts" }],
		["EnterWorktree", {}],
		["mcp__github__merge_pull_request", {}],
		["Bash", { command: "pnpm test" }],
		["Bash", { command: "gh pr merge 1 --squash" }],
		["Bash", { command: "git checkout -- ." }],
		["Bash", { command: "rm -rf packages" }],
		["Bash", { command: "find . -delete" }],
		["Bash", { command: "bash scripts/other.sh" }],
		["Bash", { command: "bash -x scripts/shift-record.sh" }],
		["Bash", { command: "bash tmp/worktrees/shift/scripts/shift-record.sh" }],
		["Bash", { command: "BASH_ENV=x.sh bash scripts/shift-record.sh" }],
		["Bash", { command: "cd tmp && bash scripts/shift-record.sh" }],
		["Bash", { command: "bash scripts/shift-record.sh > a.ts" }],
		["Bash", { command: "bash scripts/shift-record.sh --stop $(rm a.ts)" }],
		["Bash", { command: "echo $(rm a.ts)" }],
		["Monitor", { command: "node server.js" }],
	])("denies %s %o", (name, input) => {
		const denied = tool(name, input);
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("deadline");
	});
});

describe("the record script after the deadline", () => {
	const script = "bash scripts/shift-record.sh";

	/** The shift as first seen, then past its deadline. */
	function late(change: () => void = () => {}) {
		startShift(121);
		tool("Read");
		change();
		return bash(script);
	}

	it("runs when what it runs is as develop was at shift start", () => {
		const denied = late(() => {
			// develop moving on, and other files, change nothing.
			git("commit", "-qm", "later", "--allow-empty");
			git("update-ref", "refs/remotes/origin/develop", "HEAD");
			write("apps/x.ts", "new");
		});
		expect(denied).toEqual({ status: 0, stderr: "" });
	});

	it.each(CONTROLLED)("is refused after an uncommitted edit to %s", (path) => {
		expect(late(() => write(path, "changed")).status).toBe(2);
	});

	it("is refused after a committed change, even if develop has it too", () => {
		const denied = late(() => {
			write("scripts/shift-record.sh", "changed");
			git("commit", "-qam", "change");
			git("update-ref", "refs/remotes/origin/develop", "HEAD");
		});
		expect(denied.status).toBe(2);
	});

	it("is refused with a new file beside it", () => {
		const denied = late(() => write("packages/ci/src/guard-utils.js", "x"));
		expect(denied.status).toBe(2);
	});

	it("is refused when develop's commit couldn't be pinned", () => {
		git("update-ref", "-d", "refs/remotes/origin/develop");
		expect(late().status).toBe(2);
	});

	it.each([
		`PATH=/tmp/x ${script}`,
		`PATH=/tmp/x; ${script}`,
		`PATH=/tmp/x && ${script}`,
		`env PATH=/tmp/x ${script}`,
		`command ${script}`,
		`time ${script}`,
		`git status && ${script}`,
		`${script} && git status`,
		`${script}; ls`,
		`ls | ${script}`,
		`${script} --stop "$(git status)"`,
		`(${script})`,
	])("is refused as %s", (command) => {
		startShift(121);
		expect(bash(command).status).toBe(2);
	});
});

describe("handing over by REST", () => {
	const api = "gh api";
	const pulls = "'repos/{owner}/{repo}/pulls'";
	const create = `${api} ${pulls} -f title='T-1: x (y)' -f head=feat/m/t-1-x -f base=develop`;
	const allowed = [
		`${create} -F body=@tmp/handoff/b.md --jq .html_url`,
		`${create} -F draft=true -f body="$(cat tmp/handoff/b.md)"`,
		`${api} -X PATCH 'repos/{owner}/{repo}/pulls/7' -F body=@tmp/handoff/b.md`,
		`${api} --method=PATCH repos/AWM-Development/QuestLog/pulls/7 --field=body=done`,
		`${api} 'repos/{owner}/{repo}/issues/7/comments' -F body=@tmp/handoff/b.md`,
		`${api} --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[]'`,
		`${api} -i 'repos/{owner}/{repo}/pulls/7' -q .head.sha`,
		`${api} --include rate_limit --silent`,
	];
	const denied = [
		`${api} ${pulls} -f title=x -f head=y -f base=main`,
		`${api} ${pulls} -f title=x -f head=y`,
		`${create} -f base=main`,
		`${create} -F maintainer_can_modify=true`,
		`${api} -X PUT 'repos/{owner}/{repo}/pulls/7/merge' -f merge_method=squash`,
		`${api} -X PATCH 'repos/{owner}/{repo}/pulls/7' -f state=closed`,
		`${api} -X PATCH 'repos/{owner}/{repo}/pulls/7' -f body=x -f base=main`,
		`${api} 'repos/{owner}/{repo}/pulls/7' -f body=x`,
		`${api} 'repos/{owner}/{repo}/issues/7/labels' -f 'labels[]=x'`,
		`${api} -X DELETE 'repos/{owner}/{repo}/issues/7/comments' -f body=x`,
		`${api} 'repos/other/repo/issues/7/comments' -f body=x`,
		`${api} 'repos/{owner}/{repo}/issues/7/comments' --input c.json`,
		`${api} 'repos/{owner}/{repo}/issues/7/comments' -f body=x --hostname example.com`,
		`${api} graphql -f query=x`,
		`${api} graphql`,
		`${api} -iXPUT 'repos/{owner}/{repo}/pulls/7/merge'`,
		`${api} -XPUT 'repos/{owner}/{repo}/pulls/7/merge'`,
		`${api} 'repos/{owner}/{repo}/pulls/7/merge' -iX PUT`,
		`${api} --method=PUT 'repos/{owner}/{repo}/pulls/7/merge'`,
		`${api} -fbody=x 'repos/{owner}/{repo}/issues/7/labels'`,
		`${api} -iF labels=x 'repos/{owner}/{repo}/issues/7/labels'`,
		`${api} --field=ref=x 'repos/{owner}/{repo}/git/refs'`,
		`${api} --raw-field=ref=x 'repos/{owner}/{repo}/git/refs'`,
		`${api} --input=c.json 'repos/{owner}/{repo}/pulls/7/merge'`,
		`${api} 'repos/{owner}/{repo}/git/refs' -f ref=refs/heads/x -f sha=abc`,
	];

	it("lets the routine's own closing commands run after the deadline", () => {
		startShift(122);
		const routine = readFileSync(
			join(repo, "Docs/tickets/EXECUTOR_ROUTINE.md"),
			"utf-8",
		);
		const closing = routine.split(/^## /m).find((s) => s.startsWith("6. "));
		const commands = [...(closing ?? "").matchAll(/^```bash\n([\s\S]*?)^```/gm)]
			.map((block) => block[1] as string)
			.filter((block) => /shift-record\.sh|rm tmp\/shift\.json/.test(block))
			.join("")
			.replaceAll("<shiftId>", "s1")
			.replaceAll("<date>", "2026-12-24")
			.replaceAll("<pr>", "376")
			.trim()
			.split("\n");
		expect(commands).toHaveLength(5);
		for (const command of commands) {
			expect(bash(command), command).toEqual({ status: 0, stderr: "" });
		}
	});

	// Minute 105 to the deadline, the save window, and the hour after it.
	describe.each([110, 122, 140])("at minute %i", (minute) => {
		beforeEach(() => startShift(minute));

		it.each(allowed)("allows %s", (command) => {
			expect(bash(command)).toEqual({ status: 0, stderr: "" });
		});
	});

	describe.each([122, 140])("at minute %i", (minute) => {
		beforeEach(() => startShift(minute));

		it.each(denied)("denies %s", (command) => {
			expect(bash(command).status).toBe(2);
		});
	});
});

describe("a shift file that can't be read, with nothing pinned", () => {
	beforeEach(() => writeFileSync(join(root, "tmp/shift.json"), "{"));

	it.each(["Agent", "SendMessage", "Workflow"])(
		"denies %s and names the file to delete",
		(name) => {
			const denied = tool(name);
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain(join(root, "tmp/shift.json"));
		},
	);

	it.each(["Read", "Edit", "Write", "Bash"])("allows %s", (name) => {
		const input = { file_path: join(root, "a.ts"), command: "echo x > a.ts" };
		expect(tool(name, input).status).toBe(0);
	});

	it("never blocks a subagent from stopping", () => {
		expect(event("SubagentStop", "a1").status).toBe(0);
	});
});

describe("a pinned shift whose file can't be read", () => {
	it("denies its session's launches and edits", () => {
		startShift(10);
		tool("Read");
		writeFileSync(join(root, "tmp/shift.json"), "{");
		expect(launch().status).toBe(2);
		expect(edit("a.ts").status).toBe(2);
		expect(edit("tmp/shift.json").status).toBe(0);
	});
});

describe("denials", () => {
	it("name the file and folder that would clear them", () => {
		startShift(85);
		const { stderr } = launch();
		expect(stderr).toContain(join(root, "tmp/shift.json"));
		expect(stderr).toContain(pinDir());
	});
});

describe("when the check itself fails", () => {
	/** A `node` that fails, as a missing or broken one does. */
	function broken(tool_name: string) {
		const bin = join(home, "bin");
		mkdirSync(bin, { recursive: true });
		writeFileSync(join(bin, "node"), "#!/bin/sh\nexit 127\n", { mode: 0o755 });
		return send({ tool_name, tool_input: {} }, root, {
			PATH: `${bin}:${process.env.PATH}`,
		});
	}
	const onlyMarker = () => {
		startShift(10);
		tool("Read");
		rmSync(join(root, "tmp/shift.json"));
	};

	it.each(["Agent", "Edit", "Workflow"])(
		"denies %s while a shift file exists",
		(name) => {
			startShift(10);
			const denied = broken(name);
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain(join(root, "tmp/shift.json"));
			expect(denied.stderr).toContain(pinDir());
		},
	);

	it("still denies for a live pin whose file is gone", () => {
		onlyMarker();
		expect(broken("Edit").status).toBe(2);
	});

	it.each(["Agent", "Edit"])("allows %s once the pin has expired", (name) => {
		onlyMarker();
		const active = join(pinDir(), "active");
		const marker = join(active, readdirSync(active)[0] ?? "");
		const [, pin] = readFileSync(marker, "utf-8").trim().split(" ");
		writeFileSync(marker, `${Math.floor(Date.now() / 1000) - 1} ${pin}\n`);
		expect(broken(name).status).toBe(0);
	});

	it("allows edits when only a marker is left and its pin is gone", () => {
		onlyMarker();
		rmSync(join(pinDir(), "s1.json"));
		expect(broken("Edit").status).toBe(0);
	});
});

describe("the pinned shift", () => {
	/** The hook sees the shift at this minute, then the file is changed. */
	function seenAt(minute: number, extra: Record<string, unknown> = {}) {
		startShift(minute, extra);
		expect(tool("Read").status).toBe(0);
	}

	it("is recorded outside the repo", () => {
		seenAt(10);
		expect(existsSync(join(pinDir(), "s1.json"))).toBe(true);
	});

	it.each([
		["a later startedAt", { startedAt: minutesAgo(1) }],
		["a later deadline", { deadline: minutesAgo(-500) }],
		["another mode", { mode: "holiday" }],
		["another shiftId", { shiftId: "s2" }],
	])("wins over %s in the file", (_name, change) => {
		seenAt(90);
		startShift(90, change);
		const denied = launch();
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("minute 85 passed");
		expect(denied.stderr).toContain("pinned values still apply");
	});

	it("stops a session the file was rewritten to name", () => {
		seenAt(10);
		startShift(10, { sessionId: "resumed" });
		const denied = tool("Agent", {}, { session_id: "resumed" });
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("is not shift s1's session");
		// The original session keeps the pinned minute, whatever the file says.
		startShift(105, { sessionId: "resumed" });
		expect(launch().status).toBe(0);
	});

	it("applies after the file is gone", () => {
		seenAt(105);
		rmSync(join(root, "tmp/shift.json"));
		const denied = edit("a.ts");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("tmp/shift.json is gone");
	});

	it("keeps every ticket it has seen", () => {
		seenAt(10, { ticketsStarted: ["a", "b", "c", "d"] });
		startShift(10, { ticketsStarted: [] });
		const denied = launch();
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("4 of 4 tickets");
	});

	it("counts tickets added later", () => {
		seenAt(10);
		startShift(10, { ticketsStarted: ["a", "b", "c", "d"] });
		expect(launch().stderr).toContain("4 of 4 tickets");
	});

	it("lasts at most 120 minutes", () => {
		startShift(121, { deadline: minutesAgo(-600) });
		const denied = bash("pnpm test");
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("deadline");
	});

	it("is preferred to a file in the worktree", () => {
		seenAt(105);
		const worktree = join(root, "tmp/worktrees/T-1");
		mkdirSync(join(worktree, "tmp"), { recursive: true });
		writeFileSync(
			join(worktree, "tmp/shift.json"),
			readFileSync(join(root, "tmp/shift.json"), "utf-8")
				.replace('"s1"', '"s2"')
				.replace(/"startedAt":"[^"]*"/, `"startedAt":"${minutesAgo(1)}"`),
		);
		const call = {
			tool_name: "Edit",
			tool_input: { file_path: join(worktree, "a.ts") },
		};
		expect(send(call, worktree).status).toBe(2);
		rmSync(join(root, "tmp/shift.json"));
		expect(send(call, worktree).status).toBe(2);
	});
});

describe("a shift long over", () => {
	it("is ignored from 60 minutes after its deadline", () => {
		startShift(181);
		expect(bash("pnpm test").status).toBe(0);
		expect(launch().status).toBe(0);
	});

	it("still applies 59 minutes after its deadline", () => {
		startShift(179);
		expect(bash("pnpm test").status).toBe(2);
	});

	it("cannot be started again under the same id", () => {
		startShift(181);
		tool("Read");
		startShift(10);
		const denied = launch();
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("needs a new shiftId");
		for (const name of ["Edit", "Write"]) {
			const file = { file_path: join(root, "a.ts") };
			expect(tool(name, file).status).toBe(2);
		}
		expect(edit("tmp/shift.json").status).toBe(0);
		expect(tool("Agent", {}, { session_id: "other" }).status).toBe(0);
	});

	it("leaves no marker once it is over", () => {
		const active = () => readdirSync(join(pinDir(), "active"));
		startShift(10);
		tool("Read");
		expect(active()).toHaveLength(1);
		const path = join(pinDir(), "s1.json");
		const pin = JSON.parse(readFileSync(path, "utf-8"));
		writeFileSync(path, JSON.stringify({ ...pin, deadline: minutesAgo(61) }));
		rmSync(join(root, "tmp/shift.json"));
		tool("Read");
		expect(active()).toEqual([]);
	});
});

describe("another session", () => {
	const other = { session_id: "daytime" };

	it.each(["Agent", "Edit", "Bash", "SendMessage"])(
		"may use %s past minute 105",
		(name) => {
			startShift(110);
			const input = { file_path: join(root, "a.ts"), command: "pnpm test" };
			expect(tool(name, input, other).status).toBe(0);
		},
	);

	it("takes no lane", () => {
		startShift(10);
		tool("Read", {}, { ...other, agent_id: "d1" });
		expect(launch().status).toBe(0);
	});

	it("is left alone when a pinned shift's file can't be read", () => {
		startShift(10);
		tool("Read");
		writeFileSync(join(root, "tmp/shift.json"), "{");
		expect(tool("Agent", {}, other).status).toBe(0);
		expect(launch().status).toBe(2);
	});
});

describe("the hook's own state", () => {
	it.each([
		() => join(pinDir(), "s1.json"),
		() => join(pinDir(), "active/x"),
		() => join(root, "tmp/shift-lanes.json"),
		() => join(root, "tmp/shift-budget.json"),
		() => join(root, "tmp/worktrees/T-1/tmp/shift-lanes.json"),
	])("cannot be edited (%#)", (path) => {
		startShift(10);
		for (const name of ["Edit", "Write"]) {
			const denied = tool(name, { file_path: path() });
			expect(denied.status).toBe(2);
			expect(denied.stderr).toContain("the shift hook's own state");
		}
	});

	it.each([
		"echo {} > ~/.claude/questlog-shift/s1.json",
		"rm -rf $HOME/.claude/questlog-shift",
		'mv x "${HOME}/.claude/questlog-shift/s1.json"',
		"sed -i '' s/a/b/ tmp/shift-lanes.json",
		"echo {} | tee tmp/shift-budget.json",
		"rm tmp/shift-lanes.json",
	])("cannot be written by %s", (command) => {
		startShift(10);
		expect(bash(command).status).toBe(2);
	});

	it("can be read, and the shift file written", () => {
		startShift(10);
		expect(bash("cat ~/.claude/questlog-shift/s1.json").status).toBe(0);
		expect(edit("tmp/shift.json").status).toBe(0);
	});
});

describe("from inside a worktree", () => {
	it("uses the primary checkout's shift file", () => {
		startShift(105);
		const worktree = join(root, "tmp/worktrees/T-1");
		mkdirSync(worktree, { recursive: true });
		const denied = send(
			{
				tool_name: "Edit",
				tool_input: { file_path: join(worktree, "a.ts") },
			},
			worktree,
		);
		expect(denied.status).toBe(2);
		expect(denied.stderr).toContain("minute 105");
	});
});

describe("registration", () => {
	it("runs on every tool call and on subagent start and stop", () => {
		const { hooks } = JSON.parse(
			readFileSync(join(repo, ".claude/settings.json"), "utf-8"),
		);
		const matcherFor = (name: string) =>
			hooks[name]?.find((entry: { hooks: { command: string }[] }) =>
				entry.hooks[0]?.command.endsWith("/shift-limits.sh"),
			);
		expect(matcherFor("PreToolUse").matcher).toBe("*");
		expect(matcherFor("SubagentStart")).toBeDefined();
		expect(matcherFor("SubagentStop")).toBeDefined();
		for (const name of ["PostToolUse", "PostToolUseFailure"]) {
			expect(matcherFor(name).matcher).toBe("Agent|Task|Workflow|SendMessage");
		}
	});
});

describe("the shift's own paperwork", () => {
	const RECORD_PR = "Record PR #9, branch chore/s1-record: merge it.";
	const MERGE = `git show origin/develop:scripts/merge-pr.sh | bash -s -- 9 ${"a".repeat(40)}`;
	const recordWritten = () =>
		write("tmp/worktrees/s1/Docs/tickets/shift-records/2026-12-24-s1.md", "x");
	const reviewer = (prompt = RECORD_PR) =>
		tool("Agent", { subagent_type: "reviewer", prompt });

	describe.each([110, 122])("at minute %i", (minute) => {
		beforeEach(() => startShift(minute));

		it("lets a reviewer launch for the record PR once the record is written", () => {
			recordWritten();
			expect(reviewer()).toEqual({ status: 0, stderr: "" });
		});

		it("doesn't before the record is written", () => {
			expect(reviewer().status).toBe(2);
		});

		it("doesn't for any other review, or any other agent", () => {
			recordWritten();
			expect(reviewer("Ticket T-001, PR #3").status).toBe(2);
			expect(
				tool("Agent", { subagent_type: "implementer", prompt: RECORD_PR })
					.status,
			).toBe(2);
		});
	});

	it("doesn't launch it once the save window has closed", () => {
		startShift(126);
		recordWritten();
		expect(reviewer().status).toBe(2);
	});

	it.each([MERGE, `git fetch origin develop && ${MERGE} 2>&1`])(
		"runs the merge in the save window: %s",
		(command) => {
			startShift(124);
			recordWritten();
			expect(bash(command)).toEqual({ status: 0, stderr: "" });
		},
	);

	it.each([
		["after the window", 126, MERGE],
		["with more after it", 124, `${MERGE} && rm -rf packages`],
		["from another ref", 124, MERGE.replace("origin/develop", "HEAD")],
		["with a short sha", 124, MERGE.slice(0, -30)],
	])("denies the merge %s", (_why, minute, command) => {
		startShift(minute);
		recordWritten();
		expect(bash(command).status).toBe(2);
	});

	it("denies the merge in the save window when no record was written", () => {
		startShift(124);
		expect(bash(MERGE).status).toBe(2);
	});
});

describe("filing a ticket from minute 105", () => {
	const NEW = "tmp/worktrees/s1/Docs/tickets/backlog/T-900-found.md";

	beforeEach(() => {
		write("Docs/tickets/queue/T-001-x.md", "on develop");
		git("add", "Docs/tickets/queue/T-001-x.md");
		git("commit", "-qm", "ticket");
		git("update-ref", "refs/remotes/origin/develop", "HEAD");
		startShift(110);
	});

	it.each([NEW, NEW.replace("backlog", "queue")])("allows %s", (path) => {
		expect(tool("Write", { file_path: path }).status).toBe(0);
		expect(bash(`echo x > ${path}`).status).toBe(0);
	});

	it.each([
		"Docs/tickets/backlog/T-900-found.md",
		"tmp/worktrees/T-001/Docs/tickets/backlog/T-900-found.md",
		"tmp/worktrees/s1/Docs/tickets/queue/T-001-x.md",
		"tmp/worktrees/s1/Docs/tickets/done/T-900-found.md",
		"tmp/worktrees/s1/Docs/tickets/backlog/notes.md",
		"tmp/worktrees/s1/Docs/tickets/backlog/../../../packages/a.ts",
	])("denies %s", (path) => {
		expect(tool("Write", { file_path: path }).status).toBe(2);
	});

	it("is refused after the deadline", () => {
		startShift(121);
		expect(tool("Write", { file_path: NEW }).status).toBe(2);
	});
});
