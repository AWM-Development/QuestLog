// Finds flaky tests by running every package's default test tier repeatedly.
// Run by `scripts/find-flaky-tests.sh`, whose header describes the report.
//   [--runs <n>]          10 by default
//   [--max-minutes <n>]   60 by default

import { execFile, spawn } from "node:child_process";
import {
	mkdirSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify, stripVTControlCharacters } from "node:util";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

/** Relative to each package, under node_modules so git ignores it. */
export const RESULTS_FILE = "node_modules/.flaky-results.json";
const REPORT_FILE = "tmp/flaky-tests.json";
const KILL_GRACE_MS = 5_000;
const OUTPUT_KEPT = 64 * 1024;
const MINUTE_MS = 60_000;
/** A longer delay overflows Node's timer, which then fires at once. */
const MAX_MINUTES = Math.floor((2 ** 31 - 1) / MINUTE_MS);

export interface PackageResult {
	package: string;
	dir: string;
	/** Whether the run command said this package's tests failed. */
	failed: boolean;
	/** The Vitest JSON report, or null if the package wrote none. */
	json: string | null;
}

export interface TestResult {
	package: string;
	/** Relative to the package. */
	file: string;
	name: string;
	/** 1, then 2 for the next test of the same name in that file, and so on. */
	occurrence: number;
	passed: number;
	failed: number;
	medianMs: number | null;
	failureMessage: string | null;
}

export interface Crash {
	package: string;
	/** Counted from 1. */
	run: number;
	reason: string;
	file?: string;
	message?: string;
	/** Full names of the tests in `file` that the run skipped. */
	skipped?: string[];
}

export type Stopped = "completed" | "time-limit" | "interrupted" | "no-results";

export interface Report {
	runsRequested: number;
	runsFinished: number;
	stopped: Stopped;
	flaky: TestResult[];
	broken: TestResult[];
	crashes: Crash[];
	tests: TestResult[];
	/** The end of the output of a run that left no results at all. */
	failure?: string;
}

interface VitestFile {
	name: string;
	status: string;
	message?: string;
	assertionResults: {
		fullName: string;
		status: string;
		duration?: number;
		failureMessages?: string[];
	}[];
}

interface Parsed {
	success: boolean;
	testResults: VitestFile[];
}

function parseResults(json: string): Parsed | null {
	try {
		const parsed = JSON.parse(json) as Parsed;
		return Array.isArray(parsed.testResults) ? parsed : null;
	} catch {
		return null;
	}
}

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] as number;
	return sorted.length % 2
		? upper
		: (upper + (sorted[middle - 1] as number)) / 2;
}

/** `runs` holds the finished runs only. */
export function buildReport({
	runsRequested,
	stopped,
	runs,
	failure,
}: {
	runsRequested: number;
	stopped: Stopped;
	runs: PackageResult[][];
	failure?: string;
}): Report {
	const tests = new Map<string, TestResult & { durations: number[] }>();
	const crashes: Crash[] = [];
	// Skipped by a file that failed a test too: a hook may or may not be why.
	const doubtful: (Required<Pick<Crash, "package" | "run" | "file">> & {
		test: string;
		key: string;
	})[] = [];

	for (const [index, packages] of runs.entries()) {
		for (const { package: name, dir, failed, json } of packages) {
			const crash = (reason: string, extra: Partial<Crash> = {}) =>
				crashes.push({ package: name, run: index + 1, reason, ...extra });
			if (json === null) {
				crash("no results file");
				continue;
			}
			const parsed = parseResults(json);
			if (!parsed) {
				crash("unreadable results");
				continue;
			}
			let explained = false;
			const seen = new Map<string, number>();
			for (const suite of parsed.testResults) {
				const file = relative(dir, suite.name);
				let reported = 0;
				let failures = 0;
				const skipped: { test: string; key: string }[] = [];
				for (const test of suite.assertionResults) {
					const key = JSON.stringify([name, file, test.fullName]);
					const occurrence = (seen.get(key) ?? 0) + 1;
					seen.set(key, occurrence);
					const id = `${key}${occurrence}`;
					if (test.status !== "passed" && test.status !== "failed") {
						if (test.status === "skipped") {
							skipped.push({ test: test.fullName, key: id });
						}
						continue;
					}
					reported++;
					let result = tests.get(id);
					if (!result) {
						result = {
							package: name,
							file,
							name: test.fullName,
							occurrence,
							passed: 0,
							failed: 0,
							medianMs: null,
							failureMessage: null,
							durations: [],
						};
						tests.set(id, result);
					}
					result[test.status]++;
					if (typeof test.duration === "number") {
						result.durations.push(test.duration);
					}
					if (test.status === "failed") {
						failures++;
						explained = true;
						result.failureMessage ??= test.failureMessages?.[0] ?? null;
					}
				}
				if (suite.status !== "failed") continue;
				if (failures === 0) {
					explained = true;
					crash(
						reported
							? "test file failed with no failing test"
							: "test file failed without reporting a test",
						{
							file,
							...(suite.message && { message: suite.message }),
							...(skipped.length && {
								skipped: skipped.map(({ test }) => test),
							}),
						},
					);
				} else {
					for (const test of skipped) {
						doubtful.push({ package: name, run: index + 1, file, ...test });
					}
				}
			}
			// Vitest's JSON says nothing of an unhandled error or a failed hook.
			if (!explained && (failed || !parsed.success)) {
				crash("failed with no failing test");
			}
		}
	}

	const vanished = new Map<string, Crash & { skipped: string[] }>();
	for (const { test, key, ...where } of doubtful) {
		if (!tests.has(key)) continue;
		const group = JSON.stringify(where);
		const found = vanished.get(group) ?? {
			...where,
			reason: "tests skipped that ran in another run",
			skipped: [],
		};
		found.skipped.push(test);
		vanished.set(group, found);
	}
	crashes.push(...vanished.values());

	const all = [...tests.values()].map(({ durations, ...result }) => ({
		...result,
		medianMs: median(durations),
	}));
	return {
		runsRequested,
		runsFinished: runs.length,
		stopped,
		flaky: all.filter((test) => test.passed > 0 && test.failed > 0),
		broken: all.filter((test) => test.passed === 0 && test.failed > 0),
		crashes,
		tests: all,
		...(failure !== undefined && { failure }),
	};
}

const STOPPED_AT: Record<Stopped, string> = {
	completed: "",
	"time-limit": "stopped at the time limit: ",
	interrupted: "interrupted: ",
	"no-results": "no package wrote results: ",
};

export function formatSummary(report: Report): string {
	const lines = [
		`${STOPPED_AT[report.stopped]}${report.runsFinished} of ${report.runsRequested} runs finished, ${report.tests.length} tests seen`,
	];
	const firstLine = (text = "") =>
		stripVTControlCharacters(text).split("\n")[0]?.slice(0, 200);
	for (const [title, tests] of [
		["flaky", report.flaky],
		["broken", report.broken],
	] as const) {
		lines.push(`${title}: ${tests.length}`);
		for (const test of tests) {
			const again = test.occurrence > 1 ? ` (#${test.occurrence})` : "";
			lines.push(
				`  ${test.package} ${test.file} > ${test.name}${again}: ${test.passed} passed, ${test.failed} failed`,
				`    ${firstLine(test.failureMessage ?? "")}`,
			);
		}
	}
	const failing = new Set(
		[...report.flaky, ...report.broken].map((test) => test.package),
	);
	for (const name of failing) {
		lines.push(
			`${name} has failing tests: an unhandled error or a failed hook there can't be ruled out`,
		);
	}
	lines.push(`crashes: ${report.crashes.length}`);
	for (const crash of report.crashes) {
		const file = crash.file ? ` ${crash.file}` : "";
		const message = crash.message ? `: ${firstLine(crash.message)}` : "";
		lines.push(
			`  run ${crash.run} ${crash.package}${file}: ${crash.reason}${message}`,
		);
		if (crash.skipped) lines.push(`    skipped: ${crash.skipped.join("; ")}`);
	}
	if (report.failure) {
		lines.push("the last run's output ends:", report.failure);
	}
	return lines.join("\n");
}

/** The workspace packages with a `test` script, by name. */
function testPackages(root: string): { package: string; dir: string }[] {
	const workspace = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");
	const parents = [...workspace.matchAll(/^\s*-\s*["']?([^"'\n]+)\/\*/gm)];
	return parents
		.flatMap(([, parent = ""]) =>
			readdirSync(join(root, parent)).flatMap((entry) => {
				const dir = join(root, parent, entry);
				let manifest: { name: string; scripts?: { test?: string } };
				try {
					manifest = JSON.parse(
						readFileSync(join(dir, "package.json"), "utf8"),
					);
				} catch (error) {
					const { code } = error as NodeJS.ErrnoException;
					if (code === "ENOENT" || code === "ENOTDIR") return [];
					throw error;
				}
				return manifest.scripts?.test ? [{ package: manifest.name, dir }] : [];
			}),
		)
		.sort((a, b) => a.package.localeCompare(b.package));
}

/**
 * `root`'s descendants and every member of a process group one of them leads,
 * which still finds a process whose parent has gone.
 */
async function processTree(known: Set<number>): Promise<number[]> {
	const { stdout } = await promisify(execFile)(
		"ps",
		["-A", "-o", "pid=,ppid=,pgid=,stat="],
		{ maxBuffer: 16 * 1024 * 1024 },
	);
	const running = stdout
		.trim()
		.split("\n")
		.map((line) => line.trim().split(/\s+/))
		.filter(([, , , stat]) => !stat?.startsWith("Z"))
		.map(([pid, ppid, pgid]) => [Number(pid), Number(ppid), Number(pgid)]);
	let size = -1;
	while (size !== known.size) {
		size = known.size;
		for (const [pid = 0, ppid = 0, pgid = 0] of running) {
			if (known.has(ppid) || known.has(pgid)) known.add(pid);
		}
	}
	return running.map(([pid = 0]) => pid).filter((pid) => known.has(pid));
}

function signalAll(pids: number[], signal: NodeJS.Signals) {
	for (const pid of pids) {
		try {
			process.kill(pid, signal);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
}

/** Stops the process and everything it started, politely first. */
async function killTree(root: number) {
	const known = new Set([root]);
	let alive = await processTree(known);
	signalAll(alive, "SIGTERM");
	const deadline = Date.now() + KILL_GRACE_MS;
	while (alive.length && Date.now() < deadline) {
		await sleep(100);
		alive = await processTree(known);
	}
	signalAll(alive, "SIGKILL");
}

/** Runs the command in its own process group; null if `stop` cut it short. */
function runOnce(
	[file = "", ...args]: string[],
	cwd: string,
	stop: AbortSignal,
): Promise<string | null> {
	return new Promise((resolve, reject) => {
		const child = spawn(file, args, {
			cwd,
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		const keep = (chunk: string) => {
			output = (output + chunk).slice(-OUTPUT_KEPT);
		};
		child.stdout.setEncoding("utf8").on("data", keep);
		child.stderr.setEncoding("utf8").on("data", keep);

		// Listened for from the start: it can fire in the same tick as "exit".
		const closed = new Promise((done) => child.once("close", done));

		let killing: Promise<void> | undefined;
		const abort = () => {
			if (child.pid) killing = killTree(child.pid);
		};
		stop.addEventListener("abort", abort, { once: true });

		child.on("error", reject);
		child.on("exit", async () => {
			stop.removeEventListener("abort", abort);
			try {
				await killing;
				// A process the run left behind would hold the pipes open.
				if (child.pid) signalAll([-child.pid], "SIGKILL");
				const grace = new AbortController();
				await Promise.race([
					closed,
					sleep(1_000, undefined, { signal: grace.signal }),
				]);
				grace.abort();
				child.stdout.destroy();
				child.stderr.destroy();
				resolve(stop.aborted ? null : stripVTControlCharacters(output));
			} catch (error) {
				reject(error);
			}
		});
	});
}

export async function findFlakyTests({
	root,
	runs,
	maxMs,
	command,
	signal,
	onRun,
}: {
	root: string;
	runs: number;
	maxMs: number;
	/** One pass of the suite, leaving `RESULTS_FILE` in each package. */
	command: string[];
	/** Aborting it stops the run in progress. */
	signal?: AbortSignal;
	onRun?: (run: number) => void;
}): Promise<Report> {
	const base = realpathSync(root);
	const packages = testPackages(base);
	const removeResults = () => {
		for (const { dir } of packages) {
			rmSync(join(dir, RESULTS_FILE), { force: true });
		}
	};
	const timeLimit = AbortSignal.timeout(maxMs);
	const stop = AbortSignal.any(
		signal ? [signal, timeLimit] : ([timeLimit] as AbortSignal[]),
	);
	const finished: PackageResult[][] = [];
	let failure: string | undefined;

	try {
		while (finished.length < runs && !stop.aborted) {
			removeResults();
			onRun?.(finished.length + 1);
			const output = await runOnce(command, base, stop);
			if (output === null) break;
			// Turbo's closing line: "Failed:    a#test, b#test".
			const failed = new Set(
				output
					.match(/^\s*Failed:\s+(.+)$/m)?.[1]
					?.split(",")
					.map((task) => task.trim().replace(/#test$/, "")),
			);
			const results = packages.map(({ package: name, dir }) => {
				let json: string | null = null;
				try {
					json = readFileSync(join(dir, RESULTS_FILE), "utf8");
				} catch (error) {
					if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
				}
				return { package: name, dir, failed: failed.has(name), json };
			});
			// Turbo itself never got going, so this was no run of the suite.
			if (results.every(({ json }) => json === null)) {
				failure = output.trim().split("\n").slice(-10).join("\n");
				break;
			}
			finished.push(results);
		}
	} finally {
		removeResults();
	}

	let stopped: Stopped = "completed";
	if (finished.length < runs) {
		if (failure !== undefined) stopped = "no-results";
		else stopped = signal?.aborted ? "interrupted" : "time-limit";
	}
	return buildReport({
		runsRequested: runs,
		stopped,
		runs: finished,
		failure,
	});
}

function positive(option: string, value: string): number {
	const number = Number(value);
	if (!(number > 0)) throw new Error(`--${option} needs a number above 0`);
	return number;
}

async function main() {
	const { values } = parseArgs({
		options: {
			runs: { type: "string", default: "10" },
			"max-minutes": { type: "string", default: "60" },
		},
	});
	const runs = positive("runs", values.runs);
	if (!Number.isInteger(runs)) throw new Error("--runs needs a whole number");
	const minutes = positive("max-minutes", values["max-minutes"]);
	if (minutes > MAX_MINUTES) {
		throw new Error(`--max-minutes can't be above ${MAX_MINUTES}`);
	}
	const maxMs = Math.ceil(minutes * MINUTE_MS);

	const root = resolveRepoRoot();
	const reportFile = join(root, REPORT_FILE);
	// An interrupted or failed start must not leave an earlier report to be read.
	rmSync(reportFile, { force: true });

	const interrupt = new AbortController();
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => interrupt.abort());
	}

	const report = await findFlakyTests({
		root,
		runs,
		maxMs,
		signal: interrupt.signal,
		command: [
			join(root, "node_modules/.bin/turbo"),
			"run",
			"test",
			"--force",
			"--continue",
			"--",
			"--reporter=json",
			`--outputFile=${RESULTS_FILE}`,
		],
		onRun: (run) => console.error(`run ${run} of ${runs}...`),
	});

	mkdirSync(join(root, "tmp"), { recursive: true });
	writeFileSync(reportFile, `${JSON.stringify(report, null, "\t")}\n`);
	console.log(formatSummary(report));
	console.log(`full report: ${REPORT_FILE}`);
	process.exitCode = report.stopped === "completed" ? 0 : 1;
}

if (isEntryPoint(import.meta.url)) {
	main().catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
