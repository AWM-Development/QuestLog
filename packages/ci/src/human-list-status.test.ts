import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readiness } from "./pr-readiness.js";
import type { PullDetails } from "./pulls.js";
import { checkRuns, verdict } from "./test-helpers.js";

const root = resolve(__dirname, "../../..");
const SCRIPT = "scripts/ci-human-list-status.sh";
const SHA = "a".repeat(40);
const workflow = readFileSync(
	join(root, ".github/workflows/human-list.yml"),
	"utf-8",
);
const steps = workflow
	.slice(workflow.indexOf("\n    steps:"))
	.split("\n      - ");
const step = (marker: string) => steps.find((s) => s.includes(marker)) ?? "";
const guardStep = step("run-guard.sh human-list");
const statusStep = step("ci-human-list-status.sh");
/** The status step's `run: |` block, as the runner's shell gets it. */
const statusRun = (statusStep.split("run: |\n")[1] ?? "").replace(
	/^ {10}/gm,
	"",
);

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function write(path: string, content: string) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
	chmodSync(path, 0o755);
}

/** Runs the workflow's status step with a stand-in `gh`. */
function run(
	outcome: string,
	{
		ghExit = 0,
		base = "script" as "script" | "none" | "unset",
		env = {} as Record<string, string | undefined>,
	} = {},
) {
	const dir = mkdtempSync(join(tmpdir(), "human-list-status-"));
	dirs.push(dir);
	const script = readFileSync(join(root, SCRIPT), "utf-8");
	// The PR's checkout, and the base branch's copy beside it.
	write(join(dir, "pr", SCRIPT), 'echo "the PR copy" >&2\nexit 7\n');
	mkdirSync(join(dir, "base"));
	if (base === "script") write(join(dir, "base", SCRIPT), script);
	if (base === "none") write(join(dir, "pr", SCRIPT), script);
	const calls = join(dir, "calls");
	writeFileSync(calls, "");
	write(
		join(dir, "bin/gh"),
		`#!/bin/sh\nprintf '%s\\n' "$@" >> "${calls}"\nexit ${ghExit}\n`,
	);
	const result = spawnSync("bash", ["-e", "-c", statusRun], {
		cwd: join(dir, "pr"),
		encoding: "utf-8",
		env: {
			...process.env,
			PATH: `${join(dir, "bin")}:${process.env.PATH}`,
			OUTCOME: outcome,
			HEAD_SHA: SHA,
			GITHUB_REPOSITORY: "o/r",
			GUARD_BASE_DIR: base === "unset" ? undefined : join(dir, "base"),
			...env,
		},
	});
	return {
		status: result.status,
		stderr: result.stderr,
		args: readFileSync(calls, "utf-8").split("\n").filter(Boolean),
	};
}

/** The `-f key=value` pairs of a `gh api` call. */
const fields = (args: string[]) =>
	Object.fromEntries(
		args.filter((a) => a.includes("=")).map((a) => a.split(/=(.*)/s, 2)),
	);

describe("human-list.yml", () => {
	it("may set statuses, and grants nothing else to write", () => {
		expect(workflow.match(/^ {2}\w+: write$/gm)).toEqual(["  statuses: write"]);
	});

	it("leaves the verdict to a step that always follows the guard", () => {
		expect(guardStep).toContain("id: guard\n");
		expect(guardStep).toContain("continue-on-error: true\n");
		expect(statusStep).toContain("if: always()\n");
		expect(statusStep).toContain(
			"OUTCOME: ${{ steps.guard.outputs.outcome }}\n",
		);
		expect(statusStep).toContain(
			"HEAD_SHA: ${{ github.event.pull_request.head.sha }}\n",
		);
		expect(statusStep).not.toContain("continue-on-error");
		expect(steps.indexOf(statusStep)).toBe(steps.indexOf(guardStep) + 1);
	});
});

describe("the status step", () => {
	it("passes the job for a waiting PR, leaving a pending status on its head", () => {
		const { status, args } = run("waiting");
		expect(status).toBe(0);
		expect(args.slice(0, 2)).toEqual(["api", `repos/o/r/statuses/${SHA}`]);
		expect(fields(args)).toEqual({
			state: "pending",
			context: "Must-approve list",
			description: "Waiting for Alex: add the alex-approved label",
		});
	});

	it("sets success once the guard passed", () => {
		const { status, args } = run("passed");
		expect(status).toBe(0);
		expect(fields(args)).toMatchObject({
			state: "success",
			context: "Must-approve list",
		});
	});

	it.each(["", "broken", "success", "waiting "])(
		"fails and posts nothing for the outcome %j",
		(outcome) => {
			const { status, args } = run(outcome);
			expect(status).toBe(1);
			expect(args).toEqual([]);
		},
	);

	it.each(["waiting", "passed"])(
		"fails when the status can't be set for a %s PR",
		(outcome) => {
			expect(run(outcome, { ghExit: 1 }).status).not.toBe(0);
		},
	);

	it.each(["HEAD_SHA", "GITHUB_REPOSITORY"])("fails without %s", (name) => {
		const { status, args } = run("waiting", { env: { [name]: undefined } });
		expect(status).not.toBe(0);
		expect(args).toEqual([]);
	});

	it("runs the PR's own script only when the base branch has none", () => {
		expect(run("waiting", { base: "none" }).status).toBe(0);
		const unset = run("waiting", { base: "unset" });
		expect(unset.status).not.toBe(0);
		expect(unset.stderr).toContain("GUARD_BASE_DIR");
		expect(unset.args).toEqual([]);
	});

	it("posts the status that readiness reads as held, then as clear", () => {
		const judged = (outcome: string) => {
			const { context = "", state = "" } = fields(run(outcome).args);
			return readiness({ number: 7, sha: SHA } as PullDetails, "alex", {
				me: () => "alex",
				comments: () => [verdict(SHA)],
				checks: () => checkRuns(),
				statuses: () => [{ context, state, creator: "github-actions[bot]" }],
			});
		};
		expect(judged("waiting")).toEqual({ ready: true, held: true });
		expect(judged("passed")).toEqual({ ready: true, held: false });
	});
});
