// Measures the slowest tests, an uncached build and the lore searches, and
// compares the result with an earlier one. Run by
// `scripts/measure-performance.sh`, whose header describes the output.
//   [--only tests|build|search]
//   [--tests-from <flaky-tests.json>]  instead of running the flaky finder
//   [--compare <earlier result>]

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch, cpus, loadavg, platform, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
	type LoreSearchTimings,
	percentile,
	postgresMajorVersion,
	timeLoreSearches,
} from "../../core/src/db/lore-search-timings.js";
import type { Report, TestResult } from "./find-flaky-tests.js";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

const REPORT_FILE = "tmp/performance.json";
const TESTS_REPORT_FILE = "tmp/flaky-tests.json";
const SLOWEST = 20;
const TEST_RUNS = 3;
const BUILD_RUNS = 3;
const PARTS = ["tests", "build", "search"] as const;

// A figure changed when it moved by more than both. Chosen from repeated runs:
// Docs/implementation-notes.d/T-681.md.
const THRESHOLDS = {
	tests: { percent: 50, ms: 1_000 },
	build: { percent: 20, ms: 3_000 },
	search: { percent: 30, ms: 10 },
};

export type Part = (typeof PARTS)[number];

export interface Machine {
	cpu: string;
	cores: number;
	memoryGb: number;
	platform: string;
	node: number;
	postgres: number;
}

export type SlowTest = Pick<
	TestResult,
	"package" | "file" | "name" | "occurrence"
> & { medianMs: number };

export interface BuildTiming {
	medianMs: number;
	runsMs: number[];
}

export interface Measurement {
	commit: string;
	date: string;
	/** The 1-minute load average just before each part. */
	loadAverage: Partial<Record<Part, number>>;
	machine: Machine;
	tests?: SlowTest[];
	build?: BuildTiming;
	search?: LoreSearchTimings;
}

export interface Comparison {
	changes: string[];
	onlyBefore: string[];
	onlyAfter: string[];
	notCompared: string[];
}

/** Where each figure comes from; a test hands in its own. */
export interface Parts {
	root: string;
	commit: () => string;
	machine: () => Promise<Machine>;
	load: () => number;
	tests: (from?: string) => Promise<SlowTest[]>;
	build: () => Promise<BuildTiming>;
	search: () => Promise<LoreSearchTimings>;
}

export function slowestTests(report: Pick<Report, "tests">): SlowTest[] {
	return report.tests
		.flatMap(({ package: name, file, name: test, occurrence, medianMs }) =>
			medianMs === null
				? []
				: [{ package: name, file, name: test, occurrence, medianMs }],
		)
		.sort((a, b) => b.medianMs - a.medianMs)
		.slice(0, SLOWEST);
}

function machineDifference(before: Machine, after: Machine): string {
	return (Object.keys(after) as (keyof Machine)[])
		.filter((key) => before[key] !== after[key])
		.map((key) => `  ${key}: ${before[key]} vs ${after[key]}`)
		.join("\n");
}

function assertSameMachine(before: Machine, after: Machine) {
	const difference = machineDifference(before, after);
	if (difference) {
		throw new Error(
			`Results from different kinds of machine, not compared:\n${difference}`,
		);
	}
}

const round = (ms: number) => Math.round(ms * 10) / 10;

function changed(
	label: string,
	before: number,
	after: number,
	{ percent, ms }: { percent: number; ms: number },
): string[] {
	const delta = after - before;
	if (Math.abs(delta) <= ms || Math.abs(delta) <= (before * percent) / 100) {
		return [];
	}
	return [
		`${label} ${round(before)} ms -> ${round(after)} ms, ${delta > 0 ? "slower" : "faster"} by ${Math.round((Math.abs(delta) / before) * 100)}%`,
	];
}

export function compareMeasurements(
	before: Measurement,
	after: Measurement,
): Comparison {
	assertSameMachine(before.machine, after.machine);
	const comparison: Comparison = {
		changes: [],
		onlyBefore: [],
		onlyAfter: [],
		notCompared: [],
	};
	const { changes, notCompared } = comparison;
	for (const part of PARTS) {
		if (!before[part] !== !after[part]) {
			notCompared.push(
				`${part}: only in the ${before[part] ? "earlier" : "new"} result`,
			);
		}
	}

	if (before.tests && after.tests) {
		const key = (test: SlowTest) =>
			JSON.stringify([test.package, test.file, test.name, test.occurrence]);
		const label = (test: SlowTest) =>
			`${test.package} ${test.file} > ${test.name}`;
		const earlier = new Map(before.tests.map((test) => [key(test), test]));
		for (const test of after.tests) {
			const was = earlier.get(key(test));
			if (!was) {
				comparison.onlyAfter.push(label(test));
				continue;
			}
			earlier.delete(key(test));
			changes.push(
				...changed(
					`test ${label(test)}:`,
					was.medianMs,
					test.medianMs,
					THRESHOLDS.tests,
				),
			);
		}
		comparison.onlyBefore.push(...[...earlier.values()].map(label));
	}

	if (before.build && after.build) {
		changes.push(
			...changed(
				"build:",
				before.build.medianMs,
				after.build.medianMs,
				THRESHOLDS.build,
			),
		);
	}

	if (before.search && after.search) {
		if (
			JSON.stringify(before.search.seed) !== JSON.stringify(after.search.seed)
		) {
			notCompared.push("search: the seeded data differs (seed)");
		} else {
			const { searches } = before.search;
			for (const name of Object.keys(searches) as (keyof typeof searches)[]) {
				const was = searches[name];
				const now = after.search.searches[name];
				changes.push(
					...changed(
						`search ${name}: median`,
						was.medianMs,
						now.medianMs,
						THRESHOLDS.search,
					),
					...changed(
						`search ${name}: p95`,
						was.p95Ms,
						now.p95Ms,
						THRESHOLDS.search,
					),
				);
				if (was.rows !== now.rows) {
					changes.push(`search ${name}: rows ${was.rows} -> ${now.rows}`);
				}
			}
		}
	}
	return comparison;
}

export function formatComparison(comparison: Comparison): string {
	const { changes } = comparison;
	const lines = [
		changes.length ? `changed: ${changes.length}` : "no change",
		...changes.map((change) => `  ${change}`),
	];
	for (const [title, entries] of [
		["slowest tests only in the earlier result", comparison.onlyBefore],
		["slowest tests only in the new result", comparison.onlyAfter],
		["not compared", comparison.notCompared],
	] as const) {
		if (!entries.length) continue;
		lines.push(`${title}:`, ...entries.map((entry) => `  ${entry}`));
	}
	return lines.join("\n");
}

function formatMeasurement(measurement: Measurement): string {
	const { tests, build, search, loadAverage } = measurement;
	const lines = [
		`commit ${measurement.commit}, load ${Object.entries(loadAverage)
			.map(([part, load]) => `${part} ${load.toFixed(2)}`)
			.join(", ")}`,
	];
	if (tests) {
		lines.push("slowest tests:");
		for (const test of tests) {
			lines.push(
				`  ${round(test.medianMs)} ms  ${test.package} ${test.file} > ${test.name}`,
			);
		}
	}
	if (build) {
		lines.push(
			`build: ${round(build.medianMs)} ms (runs ${build.runsMs.map(round).join(", ")})`,
		);
	}
	for (const [name, result] of Object.entries(search?.searches ?? {})) {
		lines.push(
			`search ${name}: median ${round(result.medianMs)} ms, p95 ${round(result.p95Ms)} ms, ${result.rows} rows`,
		);
	}
	return lines.join("\n");
}

/** Runs to the end, passing a stop signal on; rejects if it fails. */
function runCommand(
	[file = "", ...args]: string[],
	cwd: string,
	output: "pipe" | "inherit",
): Promise<void> {
	return new Promise((done, reject) => {
		const child = spawn(file, args, { cwd, stdio: ["ignore", output, output] });
		let tail = "";
		const keep = (chunk: Buffer) => {
			tail = (tail + chunk).slice(-4_000);
		};
		child.stdout?.on("data", keep);
		child.stderr?.on("data", keep);
		let stopped: NodeJS.Signals | undefined;
		const forward = (signal: NodeJS.Signals) => {
			stopped = signal;
			child.kill(signal);
		};
		const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
		for (const signal of signals) process.on(signal, forward);
		child.on("error", reject);
		child.on("close", (code) => {
			for (const signal of signals) process.off(signal, forward);
			if (code === 0 && !stopped) done();
			else {
				reject(
					new Error(
						`${[file, ...args].join(" ")} ${stopped ? `stopped by ${stopped}` : `exited ${code}`}\n${tail}`,
					),
				);
			}
		});
	});
}

export async function medianRunMs(
	command: string[],
	cwd: string,
): Promise<BuildTiming> {
	const runsMs: number[] = [];
	for (let i = 0; i < BUILD_RUNS; i++) {
		const start = performance.now();
		await runCommand(command, cwd, "pipe");
		runsMs.push(performance.now() - start);
	}
	return { medianMs: percentile(runsMs, 50), runsMs };
}

export function defaultParts(root: string): Parts {
	return {
		root,
		commit: () =>
			execFileSync("git", ["rev-parse", "HEAD"], {
				cwd: root,
				encoding: "utf-8",
			}).trim(),
		machine: async () => ({
			cpu: cpus()[0]?.model ?? "unknown",
			cores: cpus().length,
			memoryGb: Math.round(totalmem() / 2 ** 30),
			platform: `${platform()} ${arch()}`,
			node: Number(process.versions.node.split(".")[0]),
			postgres: await postgresMajorVersion(),
		}),
		load: () => loadavg()[0] ?? 0,
		tests: async (from) => {
			if (!from) {
				await runCommand(
					["scripts/find-flaky-tests.sh", "--runs", String(TEST_RUNS)],
					root,
					"inherit",
				);
			}
			const file = resolve(root, from ?? TESTS_REPORT_FILE);
			const report = JSON.parse(readFileSync(file, "utf8")) as Report;
			if (!Array.isArray(report.tests)) {
				throw new Error(`${file} is not a flaky-finder report`);
			}
			return slowestTests(report);
		},
		build: () =>
			medianRunMs(
				[join(root, "node_modules/.bin/turbo"), "run", "build", "--force"],
				root,
			),
		search: () => timeLoreSearches({ onProgress: console.error }),
	};
}

export async function run(argv: string[], parts: Parts): Promise<void> {
	const { values } = parseArgs({
		args: argv,
		options: {
			only: { type: "string" },
			"tests-from": { type: "string" },
			compare: { type: "string" },
		},
	});
	const { only } = values;
	if (only !== undefined && !PARTS.includes(only as Part)) {
		throw new Error(`--only takes ${PARTS.join(", ")}`);
	}

	// Read before anything else: it may be the file this run replaces.
	const earlier = values.compare
		? (JSON.parse(
				readFileSync(resolve(parts.root, values.compare), "utf8"),
			) as Measurement)
		: undefined;
	if (earlier && !earlier.machine) {
		throw new Error(`${values.compare} is not a performance result`);
	}
	const machine = await parts.machine();
	if (earlier) assertSameMachine(earlier.machine, machine);

	const reportFile = join(parts.root, REPORT_FILE);
	// A failed run must not leave an earlier result to be read as its own.
	rmSync(reportFile, { force: true });
	const measurement: Measurement = {
		commit: parts.commit(),
		date: new Date().toISOString(),
		loadAverage: {},
		machine,
	};
	const wanted = (part: Part) => {
		if (only !== undefined && only !== part) return false;
		measurement.loadAverage[part] = parts.load();
		console.error(`measuring ${part}...`);
		return true;
	};
	if (wanted("tests")) {
		measurement.tests = await parts.tests(values["tests-from"]);
	}
	if (wanted("build")) measurement.build = await parts.build();
	if (wanted("search")) measurement.search = await parts.search();

	mkdirSync(dirname(reportFile), { recursive: true });
	writeFileSync(reportFile, `${JSON.stringify(measurement, null, "\t")}\n`);
	console.log(formatMeasurement(measurement));
	console.log(`full result: ${REPORT_FILE}`);
	if (earlier) {
		console.log(`compared with ${earlier.commit} of ${earlier.date}`);
		console.log(formatComparison(compareMeasurements(earlier, measurement)));
	}
}

if (isEntryPoint(import.meta.url)) {
	run(process.argv.slice(2), defaultParts(resolveRepoRoot())).catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
}
