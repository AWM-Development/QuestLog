import {
	appendFileSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	PERF_DB_NAME,
	perfDbUrl,
	timeLoreSearches,
} from "../../core/src/db/lore-search-timings.js";
import { testDbUrl } from "../../core/src/db/test-db-url.js";
import { createTestDb } from "../../core/src/db/test-helpers.js";
import {
	type Measurement,
	type Parts,
	compareMeasurements,
	defaultParts,
	formatComparison,
	medianRunMs,
	run,
	slowestTests,
} from "./measure-performance.js";

const MACHINE = {
	cpu: "Test CPU",
	cores: 4,
	memoryGb: 16,
	platform: "linux",
	node: 22,
	postgres: 16,
};

const search = (medianMs: number, rows = 40) => ({
	medianMs,
	p95Ms: medianMs * 1.2,
	rows,
	timings: 200,
});

const test = (name: string, medianMs: number) => ({
	package: "@questlog/core",
	file: "src/a.test.ts",
	name,
	occurrence: 1,
	medianMs,
});

function measurement(over: Partial<Measurement> = {}): Measurement {
	return {
		commit: "abc",
		date: "2026-12-27T00:00:00.000Z",
		loadAverage: {},
		machine: MACHINE,
		tests: [test("one", 3000), test("two", 2000)],
		build: { medianMs: 40_000, runsMs: [39_000, 40_000, 41_000] },
		search: {
			seed: {
				version: 1,
				largeChunks: 100,
				smallCampaigns: 1,
				smallChunks: 10,
			},
			searches: {
				meaning: search(10),
				keyword: search(50),
				combined: search(55),
			},
		},
		...over,
	};
}

describe("slowestTests", () => {
	it("keeps the 20 slowest by median, leaving out those with none", () => {
		const tests = Array.from({ length: 25 }, (_, i) => ({
			...test(`t${i}`, i),
			passed: 3,
			failed: 0,
			failureMessage: null,
		}));
		tests.push({ ...tests[0], name: "untimed", medianMs: null } as never);

		const slowest = slowestTests({ tests });

		expect(slowest).toHaveLength(20);
		expect(slowest[0]).toEqual(test("t24", 24));
		expect(slowest.at(-1)).toEqual(test("t5", 5));
	});
});

describe("compareMeasurements", () => {
	it("reports no change between results within the thresholds", () => {
		const after = measurement({
			build: { medianMs: 40_400, runsMs: [40_400] },
			tests: [test("one", 3050), test("two", 1990)],
		});

		const comparison = compareMeasurements(measurement(), after);

		expect(comparison.changes).toEqual([]);
		expect(formatComparison(comparison)).toContain("no change");
	});

	it("lists what got slower or faster by more than the threshold", () => {
		const after = measurement({
			build: { medianMs: 80_000, runsMs: [80_000] },
			tests: [test("one", 300), test("two", 2000)],
		});

		const { changes } = compareMeasurements(measurement(), after);

		expect(changes).toHaveLength(2);
		expect(changes.join("\n")).toMatch(/build.*slower/);
		expect(changes.join("\n")).toMatch(/one.*faster/);
	});

	it("reports a search that returns fewer rows, however fast", () => {
		const after = measurement();
		after.search = {
			...(after.search as NonNullable<Measurement["search"]>),
			searches: {
				meaning: search(10, 39.5),
				keyword: search(50),
				combined: search(55),
			},
		};

		const { changes } = compareMeasurements(measurement(), after);

		expect(changes).toEqual(["search meaning: rows 40 -> 39.5"]);
	});

	it("lists a test that is in only one result as such, not as a change", () => {
		const after = measurement({
			tests: [test("one", 3000), test("new", 9000)],
		});

		const comparison = compareMeasurements(measurement(), after);

		expect(comparison.changes).toEqual([]);
		expect(comparison.onlyBefore).toEqual([expect.stringContaining("two")]);
		expect(comparison.onlyAfter).toEqual([expect.stringContaining("new")]);
	});

	it("says what it could not compare", () => {
		const after = measurement({ build: undefined });
		after.search = {
			...(after.search as NonNullable<Measurement["search"]>),
			seed: {
				version: 2,
				largeChunks: 100,
				smallCampaigns: 1,
				smallChunks: 10,
			},
		};

		const comparison = compareMeasurements(measurement(), after);

		expect(comparison.changes).toEqual([]);
		expect(comparison.notCompared.join("\n")).toMatch(/build/);
		expect(comparison.notCompared.join("\n")).toMatch(/seed/);
	});

	it("refuses results from different kinds of machine, naming the difference", () => {
		const after = measurement({ machine: { ...MACHINE, cores: 8 } });

		expect(() => compareMeasurements(measurement(), after)).toThrow(
			/different kinds of machine.*cores: 4 vs 8/s,
		);
	});
});

describe("a search slowed on purpose", () => {
	let databaseUrl: string;
	// The server's own database, which is always there.
	const connectToServer = () => {
		vi.stubEnv("DATABASE_URL", testDbUrl("postgres"));
		return createTestDb();
	};

	// Turbo passes CLAUDE_CODE_REMOTE to core's tests and not to this package's
	// (turbo.json), so in a cloud session the worktree's port doesn't answer.
	beforeAll(async () => {
		const { client, close } = connectToServer();
		try {
			await client`SELECT 1`;
		} catch {
			vi.stubEnv("CLAUDE_CODE_REMOTE", "true");
		} finally {
			await close();
		}
		databaseUrl = perfDbUrl(`${PERF_DB_NAME}_ci`);
	});

	const time = (delayMs: number) =>
		timeLoreSearches({
			databaseUrl,
			size: { largeChunks: 120, smallCampaigns: 1, smallChunks: 20 },
			timings: 100,
			warmUps: 2,
			requireVectorIndex: false,
			beforeQueryVector: () => new Promise((done) => setTimeout(done, delayMs)),
		});

	afterAll(async () => {
		const { client, close } = connectToServer();
		const name = new URL(databaseUrl).pathname.slice(1);
		await client.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
		await close();
		vi.unstubAllEnvs();
	});

	it("is reported", async () => {
		const before = measurement({ search: await time(0) });
		const after = measurement({ search: await time(50) });

		const { changes } = compareMeasurements(before, after);

		expect(changes.join("\n")).toMatch(/search meaning: median .*slower/);
		expect(changes.join("\n")).toMatch(/search combined: median .*slower/);
	}, 120_000);
});

describe("run", () => {
	let root: string;
	let parts: Parts;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "measure-"));
		const { tests, build, search: timings } = measurement();
		parts = {
			root,
			commit: () => "abc",
			machine: async () => MACHINE,
			load: () => 0.5,
			tests: vi.fn(async () => tests as NonNullable<typeof tests>),
			build: vi.fn(async () => build as NonNullable<typeof build>),
			search: vi.fn(async () => timings as NonNullable<typeof timings>),
		};
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		rmSync(root, { recursive: true, force: true });
	});

	const written = () =>
		JSON.parse(readFileSync(join(root, "tmp/performance.json"), "utf8"));
	const printed = () => vi.mocked(console.log).mock.calls.join("\n");

	it("measures all three parts and writes them with the commit and machine", async () => {
		await run([], parts);

		expect(written()).toMatchObject({
			commit: "abc",
			machine: MACHINE,
			loadAverage: { tests: 0.5, build: 0.5, search: 0.5 },
			build: { medianMs: 40_000 },
		});
		expect(written().date).toMatch(/^\d{4}-/);
		expect(written().tests).toHaveLength(2);
		expect(written().search.searches.meaning.medianMs).toBe(10);
	});

	it("measures one part with --only", async () => {
		await run(["--only", "search"], parts);

		expect(parts.tests).not.toHaveBeenCalled();
		expect(parts.build).not.toHaveBeenCalled();
		expect(written()).not.toHaveProperty("build");
	});

	it("compares with an earlier result, even the one it is about to replace", async () => {
		await run([], parts);

		await run(["--compare", "tmp/performance.json"], parts);

		expect(printed()).toContain("no change");
	});

	it("refuses another machine's result before measuring anything", async () => {
		writeFileSync(
			join(root, "old.json"),
			JSON.stringify(measurement({ machine: { ...MACHINE, cpu: "Other" } })),
		);

		await expect(run(["--compare", "old.json"], parts)).rejects.toThrow(
			/different kinds of machine/,
		);
		expect(parts.tests).not.toHaveBeenCalled();
	});

	it("rejects an unknown part", async () => {
		await expect(run(["--only", "web"], parts)).rejects.toThrow(/--only/);
	});

	it("takes the tests from a given flaky-finder report", async () => {
		writeFileSync(
			join(root, "flaky.json"),
			JSON.stringify({ tests: [test("one", 5)] }),
		);

		await run(["--only", "tests", "--tests-from", "flaky.json"], {
			...parts,
			tests: defaultParts(root).tests,
		});

		expect(written().tests).toEqual([test("one", 5)]);
	});
});

describe("medianRunMs", () => {
	const cwd = tmpdir();

	it("runs the command three times", async () => {
		const marks = join(mkdtempSync(join(cwd, "runs-")), "marks");
		const script = `require("node:fs").appendFileSync(${JSON.stringify(marks)}, "x")`;
		appendFileSync(marks, "");

		const { medianMs, runsMs } = await medianRunMs(
			[process.execPath, "-e", script],
			cwd,
		);

		expect(readFileSync(marks, "utf8")).toBe("xxx");
		expect(runsMs).toHaveLength(3);
		expect(medianMs).toBeGreaterThan(0);
	});

	it("fails with the output of a command that fails", async () => {
		await expect(
			medianRunMs(
				[process.execPath, "-e", "console.log('boom'); process.exit(2)"],
				cwd,
			),
		).rejects.toThrow(/boom/);
	});
});
