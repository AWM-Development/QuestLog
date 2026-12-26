import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type PackageResult,
	RESULTS_FILE,
	buildReport,
	findFlakyTests,
	formatSummary,
} from "./find-flaky-tests.js";
import { resolveRepoRoot } from "./guard-utils.js";

const vitestBin = join(
	resolveRepoRoot(),
	"packages/ci/node_modules/.bin/vitest",
);

const passed = (name: string, duration = 1) => ({
	fullName: name,
	status: "passed",
	duration,
	failureMessages: [],
});
const failed = (name: string, message = "boom", duration = 1) => ({
	fullName: name,
	status: "failed",
	duration,
	failureMessages: [message],
});
const result = (
	tests: object[],
	extra: Partial<PackageResult> = {},
): PackageResult => ({
	package: "pkg",
	dir: "/repo/packages/pkg",
	failed: false,
	json: JSON.stringify({
		success: true,
		testResults: [
			{
				name: "/repo/packages/pkg/src/a.test.ts",
				status: "passed",
				message: "",
				assertionResults: tests,
			},
		],
	}),
	...extra,
});
const report = (runs: PackageResult[][]) =>
	buildReport({ runsRequested: runs.length, stopped: "completed", runs });

describe("buildReport", () => {
	it("separates flaky from broken, with counts and one failure message", () => {
		const out = report([
			[result([passed("steady", 10), passed("alt"), failed("dead", "first")])],
			[result([passed("steady", 30), failed("alt"), failed("dead", "second")])],
			[result([passed("steady", 20), passed("alt"), failed("dead")])],
		]);
		expect(out.flaky).toMatchObject([
			{ name: "alt", passed: 2, failed: 1, failureMessage: "boom" },
		]);
		expect(out.broken).toMatchObject([
			{
				package: "pkg",
				file: "src/a.test.ts",
				name: "dead",
				passed: 0,
				failed: 3,
				failureMessage: "first",
			},
		]);
		expect(out.tests.find((t) => t.name === "steady")).toMatchObject({
			passed: 3,
			failed: 0,
			medianMs: 20,
			failureMessage: null,
		});
		expect(out.runsFinished).toBe(3);
	});

	it("numbers tests that share a key and ignores skipped ones", () => {
		const out = report([
			[
				result([
					passed("same"),
					failed("same"),
					{ fullName: "off", status: "skipped", failureMessages: [] },
				]),
			],
		]);
		expect(out.tests.map((t) => [t.name, t.occurrence, t.failed])).toEqual([
			["same", 1, 0],
			["same", 2, 1],
		]);
		expect(out.flaky).toEqual([]);
	});

	it.each([
		["no results file", { json: null }],
		["unreadable results", { json: "{" }],
		["unreadable results", { json: "{}" }],
	])("reports a package with %s as crashed", (reason, extra) => {
		const out = report([[result([], extra)]]);
		expect(out.crashes).toEqual([{ package: "pkg", run: 1, reason }]);
		expect(out.tests).toEqual([]);
	});

	it("reports a test file that failed without reporting a test", () => {
		const json = JSON.stringify({
			success: false,
			testResults: [
				{
					name: "/repo/packages/pkg/src/a.test.ts",
					status: "failed",
					message: "Cannot find module",
					assertionResults: [{ fullName: "t", status: "skipped" }],
				},
			],
		});
		expect(report([[result([], { json, failed: true })]]).crashes).toEqual([
			{
				package: "pkg",
				run: 1,
				reason: "test file failed without reporting a test",
				file: "src/a.test.ts",
				message: "Cannot find module",
			},
		]);
	});

	it("reports a failed package whose tests all passed", () => {
		const out = report([[result([passed("ok")], { failed: true })]]);
		expect(out.crashes).toEqual([
			{ package: "pkg", run: 1, reason: "failed with no failing test" },
		]);
	});

	it("says how many runs finished when stopped early", () => {
		const out = buildReport({
			runsRequested: 10,
			stopped: "time-limit",
			runs: [[result([passed("ok")])]],
		});
		expect(formatSummary(out)).toContain(
			"stopped at the time limit: 1 of 10 runs finished",
		);
	});
});

describe("findFlakyTests", () => {
	let root: string;

	const write = (path: string, body: string) => {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), body);
	};
	const pkg = (name: string) =>
		write(
			`packages/${name}/package.json`,
			JSON.stringify({ name, scripts: { test: "vitest run" } }),
		);
	const node = (body: string) => {
		write("run.mjs", body);
		return [process.execPath, join(root, "run.mjs")];
	};

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "flaky-test-"));
		write("pnpm-workspace.yaml", 'packages:\n  - "packages/*"\n');
		write("packages/untested/package.json", '{"name":"untested"}');
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	/** Stands in for turbo: every package in turn, then turbo's "Failed:" line. */
	const vitestEach = (names: string[]) =>
		node(`
import { spawnSync } from "node:child_process";
const failed = ${JSON.stringify(names)}.filter((name) =>
	spawnSync(${JSON.stringify(vitestBin)}, ["run", "--globals", "--reporter=json", "--outputFile=${RESULTS_FILE}"],
		{ cwd: ${JSON.stringify(root)} + "/packages/" + name, stdio: "ignore" }).status !== 0);
if (failed.length) console.log("Failed:    " + failed.map((n) => n + "#test").join(", "));
`);

	it("tells steady, alternating and broken tests apart, with real Vitest", async () => {
		pkg("mixed");
		const counter = join(root, "counter");
		write(
			"packages/mixed/a.test.js",
			`
import { existsSync, readFileSync, writeFileSync } from "node:fs";
test("steady", () => {});
test("alternating", () => {
	const n = existsSync(${JSON.stringify(counter)}) ? Number(readFileSync(${JSON.stringify(counter)}, "utf8")) : 0;
	writeFileSync(${JSON.stringify(counter)}, String(n + 1));
	expect(n % 2).toBe(0);
});
test("always failing", () => expect(1).toBe(2));
`,
		);
		pkg("unhandled");
		write(
			"packages/unhandled/a.test.js",
			`test("passes", async () => {
	setTimeout(() => { throw new Error("stray"); });
	await new Promise((done) => setTimeout(done, 50));
});`,
		);
		pkg("dead");
		write("packages/dead/vitest.config.js", 'throw new Error("no config");');
		// A leftover from an earlier run must not pass for this one's result.
		write(
			`packages/dead/${RESULTS_FILE}`,
			JSON.stringify({
				success: true,
				testResults: [
					{ name: "old", status: "passed", assertionResults: [passed("old")] },
				],
			}),
		);

		const out = await findFlakyTests({
			root,
			runs: 2,
			maxMs: 120_000,
			command: vitestEach(["mixed", "unhandled", "dead"]),
		});

		expect(out.stopped).toBe("completed");
		expect(out.runsFinished).toBe(2);
		expect(out.flaky.map((t) => t.name)).toEqual(["alternating"]);
		expect(out.broken.map((t) => t.name)).toEqual(["always failing"]);
		expect(out.tests.map((t) => t.name)).not.toContain("old");
		expect(out.crashes).toEqual([
			{ package: "dead", run: 1, reason: "no results file" },
			{ package: "unhandled", run: 1, reason: "failed with no failing test" },
			{ package: "dead", run: 2, reason: "no results file" },
			{ package: "unhandled", run: 2, reason: "failed with no failing test" },
		]);
		for (const name of ["mixed", "unhandled", "dead"]) {
			expect(existsSync(join(root, "packages", name, RESULTS_FILE))).toBe(
				false,
			);
		}
	}, 120_000);

	// Vitest keeps its own event loop alive, so only a process of its own shows
	// a runner that lets node exit while it is still waiting.
	it("outlives a command that closed its output before exiting", () => {
		pkg("quiet");
		write(
			"main.mjs",
			`
const { findFlakyTests } = await import(${JSON.stringify(join(import.meta.dirname, "find-flaky-tests.ts"))});
const out = await findFlakyTests({ root: ${JSON.stringify(root)}, runs: 2, maxMs: 30_000,
	command: ["bash", "-c", "exec >/dev/null 2>&1; sleep 0.3"] });
console.log(out.runsFinished);
`,
		);
		const child = spawnSync(
			join(resolveRepoRoot(), "packages/ci/node_modules/.bin/tsx"),
			[join(root, "main.mjs")],
			{ encoding: "utf8" },
		);
		expect({ out: child.stdout.trim(), code: child.status }).toEqual({
			out: "2",
			code: 0,
		});
	});

	const isRunning = (pid: number) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};

	/**
	 * The first run finishes; the second hangs, with a child in a group of its
	 * own (turbo gives each task one) that ignores SIGTERM.
	 */
	const hangOnSecondRun = () => {
		pkg("slow");
		return node(`
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
const dir = ${JSON.stringify(join(root, "packages/slow/node_modules"))};
mkdirSync(dir, { recursive: true });
writeFileSync(${JSON.stringify(join(root, "packages/slow", RESULTS_FILE))}, ${JSON.stringify(
			JSON.stringify({
				success: true,
				testResults: [
					{ name: "a", status: "passed", assertionResults: [passed("ok")] },
				],
			}),
		)});
const ran = ${JSON.stringify(join(root, "ran"))};
if (!existsSync(ran)) {
	writeFileSync(ran, "");
} else {
	const child = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { detached: true, stdio: "inherit" });
	writeFileSync(${JSON.stringify(join(root, "pids"))}, process.pid + "\\n" + child.pid);
	setInterval(() => {}, 1000);
}
`);
	};
	const pids = () =>
		readFileSync(join(root, "pids"), "utf8").split("\n").map(Number);

	const expectStopped = async (
		out: Awaited<ReturnType<typeof findFlakyTests>>,
	) => {
		try {
			expect(out.runsFinished).toBe(1);
			// The stopped run's results are dropped.
			expect(out.tests).toMatchObject([{ name: "ok", passed: 1 }]);
			expect(pids()).toHaveLength(2);
			await vi.waitFor(() => expect(pids().filter(isRunning)).toEqual([]), {
				timeout: 5_000,
			});
		} finally {
			for (const pid of pids().filter(isRunning)) process.kill(pid, "SIGKILL");
		}
	};

	it("stops at the time limit and leaves no process running", async () => {
		const out = await findFlakyTests({
			root,
			runs: 3,
			maxMs: 4_000,
			command: hangOnSecondRun(),
		});
		expect(out.stopped).toBe("time-limit");
		await expectStopped(out);
	}, 60_000);

	it("stops the same way when interrupted", async () => {
		const command = hangOnSecondRun();
		const interrupt = new AbortController();
		const running = findFlakyTests({
			root,
			runs: 3,
			maxMs: 60_000,
			command,
			signal: interrupt.signal,
		});
		await vi.waitFor(() => expect(pids()).toHaveLength(2), { timeout: 20_000 });
		interrupt.abort();
		const out = await running;
		expect(out.stopped).toBe("interrupted");
		await expectStopped(out);
	}, 60_000);
});
