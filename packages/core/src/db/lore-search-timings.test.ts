import postgres from "postgres";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
	PERF_DB_NAME,
	perfDbUrl,
	percentile,
	timeLoreSearches,
} from "./lore-search-timings.js";
import { FAKE_HOSTED_DB_URL, testDbUrl } from "./test-db-url.js";

const DB_NAME = `${PERF_DB_NAME}_unit`;
const SIZE = { largeChunks: 120, smallCampaigns: 2, smallChunks: 20 };
const OPTIONS = {
	databaseUrl: perfDbUrl(DB_NAME),
	size: SIZE,
	timings: 100,
	warmUps: 2,
	requireVectorIndex: false,
};

afterAll(async () => {
	const admin = postgres(testDbUrl("postgres"), { max: 1 });
	const name = new URL(OPTIONS.databaseUrl).pathname.slice(1);
	await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
	await admin.end();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("percentile", () => {
	it("interpolates between the nearest timings", () => {
		expect(percentile([4, 1, 3, 2], 50)).toBe(2.5);
		expect(percentile([1, 2, 3], 50)).toBe(2);
		expect(percentile([0, 100], 95)).toBe(95);
		expect(percentile([7], 95)).toBe(7);
	});
});

describe("perfDbUrl", () => {
	it("names its own database, whatever DATABASE_URL says", () => {
		vi.stubEnv("DATABASE_URL", FAKE_HOSTED_DB_URL);

		expect(perfDbUrl()).toBe(testDbUrl("questlog_test_perf"));
	});
});

describe("timeLoreSearches", () => {
	it("refuses a database that isn't local", async () => {
		await expect(
			timeLoreSearches({ ...OPTIONS, databaseUrl: FAKE_HOSTED_DB_URL }),
		).rejects.toThrow(/non-local/);
	});

	it("refuses a local database that isn't its own, since a reseed drops it", async () => {
		await expect(
			timeLoreSearches({ ...OPTIONS, databaseUrl: testDbUrl("questlog") }),
		).rejects.toThrow(/questlog_test_perf/);
	});

	it("times the three searches without calling fetch or reading DATABASE_URL", async () => {
		const fetchSpy = vi.fn();
		vi.stubGlobal("fetch", fetchSpy);
		vi.stubEnv("DATABASE_URL", FAKE_HOSTED_DB_URL);

		const result = await timeLoreSearches(OPTIONS);

		expect(fetchSpy).not.toHaveBeenCalled();
		expect(result.seed).toMatchObject(SIZE);
		for (const search of Object.values(result.searches)) {
			expect(search.timings).toBeGreaterThanOrEqual(100);
			expect(search.medianMs).toBeGreaterThan(0);
			expect(search.p95Ms).toBeGreaterThanOrEqual(search.medianMs);
			expect(search.rows).toBeGreaterThan(0);
		}
		expect(result.searches.meaning.rows).toBe(40);
	}, 60_000);

	it("keeps the seeded database, and reseeds when the seed differs", async () => {
		const seeds: string[] = [];
		const run = (size: typeof SIZE) =>
			timeLoreSearches({
				...OPTIONS,
				size,
				onProgress: (line) => seeds.push(line),
			});
		await run(SIZE);
		seeds.length = 0;

		await run(SIZE);
		expect(seeds.join("\n")).not.toContain("seeding");

		await run({ ...SIZE, largeChunks: 30 });
		expect(seeds.join("\n")).toContain("seeding");
	}, 60_000);

	it("fails when Postgres doesn't pick the vector index", async () => {
		await expect(
			timeLoreSearches({ ...OPTIONS, requireVectorIndex: true }),
		).rejects.toThrow(/chunks_embedding_hnsw_idx/);
	}, 60_000);

	it("refuses fewer than 100 timings", async () => {
		await expect(
			timeLoreSearches({ ...OPTIONS, timings: 99 }),
		).rejects.toThrow(/100/);
	});
});
