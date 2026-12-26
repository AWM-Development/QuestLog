import { spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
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
				skipped: ["t"],
			},
		]);
	});

	it("reports a failed package whose tests all passed", () => {
		const out = report([[result([passed("ok")], { failed: true })]]);
		expect(out.crashes).toEqual([
			{ package: "pkg", run: 1, reason: "failed with no failing test" },
		]);
	});

	const skipped = (name: string) => ({ fullName: name, status: "skipped" });
	const failedFile = (tests: object[]) =>
		result([], {
			failed: true,
			json: JSON.stringify({
				success: false,
				testResults: [
					{
						name: "/repo/packages/pkg/src/a.test.ts",
						status: "failed",
						message: "",
						assertionResults: tests,
					},
				],
			}),
		});

	it("reports tests a failed file skipped though they ran in another run", () => {
		const out = report([
			[failedFile([failed("dead"), passed("hooked"), skipped("off")])],
			[failedFile([failed("dead"), skipped("hooked"), skipped("off")])],
		]);
		expect(out.crashes).toEqual([
			{
				package: "pkg",
				run: 2,
				reason: "tests skipped that ran in another run",
				file: "src/a.test.ts",
				skipped: ["hooked"],
			},
		]);
		expect(formatSummary(out)).toContain("skipped: hooked");
	});

	it("says what it can't rule out in a package with failing tests", () => {
		const line = "pkg has failing tests: an unhandled error or a failed hook";
		expect(formatSummary(report([[result([failed("dead")])]]))).toContain(line);
		expect(formatSummary(report([[result([passed("ok")])]]))).not.toContain(
			line,
		);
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

	it("reports a failed hook beside a failing test, with real Vitest", async () => {
		pkg("hooks");
		write(
			"packages/hooks/failing.test.js",
			'test("always failing", () => expect(1).toBe(2));',
		);
		write(
			"packages/hooks/before.test.js",
			`test("sibling", () => {});
describe("hooked", () => {
	beforeAll(() => { throw new Error("before"); });
	test("never ran", () => {});
});`,
		);
		write(
			"packages/hooks/after.test.js",
			`afterAll(() => { throw new Error("after"); });
test("ran", () => {});`,
		);

		const out = await findFlakyTests({
			root,
			runs: 1,
			maxMs: 60_000,
			command: vitestEach(["hooks"]),
		});

		const crash = {
			package: "hooks",
			run: 1,
			reason: "test file failed with no failing test",
		};
		expect(out.broken.map((t) => t.name)).toEqual(["always failing"]);
		expect(out.crashes).toMatchObject([
			{ ...crash, file: "after.test.js" },
			{ ...crash, file: "before.test.js", skipped: ["hooked never ran"] },
		]);
	}, 120_000);

	it.each([
		["fails", "exit 1"],
		["exits 0", "true"],
	])(
		"counts no run when the command %s without any results",
		async (_how, body) => {
			pkg("quiet");
			const out = await findFlakyTests({
				root,
				runs: 2,
				maxMs: 30_000,
				command: ["bash", "-c", `echo turbo is broken; ${body}`],
			});
			expect(out).toMatchObject({ runsFinished: 0, stopped: "no-results" });
			expect(formatSummary(out)).toContain(
				"no package wrote results: 0 of 2 runs finished",
			);
			expect(formatSummary(out)).toContain("turbo is broken");
		},
	);

	describe("scripts/find-flaky-tests.sh", () => {
		const repoRoot = resolveRepoRoot();

		const script = (turbo: string, ...args: string[]) => {
			for (const file of [
				"scripts/find-flaky-tests.sh",
				"packages/ci/src/find-flaky-tests.ts",
				"packages/ci/src/guard-utils.ts",
			]) {
				write(file, readFileSync(join(repoRoot, file), "utf8"));
			}
			cpSync(
				join(repoRoot, "packages/core/src/usage-capture"),
				join(root, "packages/core/src/usage-capture"),
				{ recursive: true },
			);
			write("package.json", '{"type":"module"}');
			const tsx = join(repoRoot, "packages/ci/node_modules/.bin/tsx");
			write(
				"packages/ci/node_modules/.bin/tsx",
				`#!/bin/bash\nexec "${tsx}" "$@"\n`,
			);
			write("node_modules/.bin/turbo", `#!/bin/bash\n${turbo}\n`);
			for (const bin of [
				"packages/ci/node_modules/.bin/tsx",
				"node_modules/.bin/turbo",
			]) {
				chmodSync(join(root, bin), 0o755);
			}
			spawnSync("git", ["init", "-q"], { cwd: root });
			return spawnSync("bash", ["scripts/find-flaky-tests.sh", ...args], {
				cwd: root,
				encoding: "utf8",
			});
		};
		const written = () =>
			JSON.parse(readFileSync(join(root, "tmp/flaky-tests.json"), "utf8"));
		const green = JSON.stringify({
			success: true,
			testResults: [
				{ name: "a", status: "passed", assertionResults: [passed("ok")] },
			],
		});

		it("runs turbo uncached past failures, writes the report and exits 0", () => {
			pkg("one");
			const child = script(
				`echo "$@" >> turbo-args; mkdir -p packages/one/node_modules; echo '${green}' > packages/one/${RESULTS_FILE}`,
				"--runs",
				"2",
			);
			expect(child.status).toBe(0);
			const args = `run test --force --continue -- --reporter=json --outputFile=${RESULTS_FILE}\n`;
			expect(readFileSync(join(root, "turbo-args"), "utf8")).toBe(args + args);
			expect(child.stdout).toContain("2 of 2 runs finished, 1 tests seen");
			expect(written()).toMatchObject({
				runsRequested: 2,
				runsFinished: 2,
				stopped: "completed",
				tests: [{ package: "one", name: "ok", passed: 2 }],
			});
		});

		it("exits 1 when turbo can't start", () => {
			pkg("one");
			const child = script("exit 1", "--runs", "1");
			expect(child.status).toBe(1);
			expect(written()).toMatchObject({
				runsFinished: 0,
				stopped: "no-results",
			});
		});

		it("refuses a time limit the timer can't hold", () => {
			pkg("one");
			const child = script("exit 0", "--max-minutes", "35792");
			expect(child.status).toBe(1);
			expect(child.stderr).toContain("--max-minutes can't be above 35791");
			expect(existsSync(join(root, "tmp/flaky-tests.json"))).toBe(false);
		});
	});

	// Vitest keeps its own event loop alive, so only a process of its own shows
	// a runner that lets node exit while it is still waiting.
	it("outlives a command that closed its output before exiting", () => {
		pkg("quiet");
		write(
			"main.mjs",
			`
const { findFlakyTests } = await import(${JSON.stringify(join(import.meta.dirname, "find-flaky-tests.ts"))});
const out = await findFlakyTests({ root: ${JSON.stringify(root)}, runs: 2, maxMs: 30_000,
	command: ["bash", "-c", "exec >/dev/null 2>&1; mkdir -p packages/quiet/node_modules; echo '{}' > packages/quiet/${RESULTS_FILE}; sleep 0.3"] });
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
