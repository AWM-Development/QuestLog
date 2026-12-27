// Times the three lore searches against a seeded database of its own. Run by
// `scripts/measure-performance.sh`. Its vectors are made up, so nothing here
// calls a paid service, and it never reads DATABASE_URL.

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres, { type Sql } from "postgres";
import {
	CONTEXT_CONFIG,
	contextService,
	keywordSearch,
} from "../services/context.service.js";
import { searchService } from "../services/search.service.js";
import type { FetchFn } from "../services/voyage.client.js";
import { REQUIRED_EXTENSIONS, migrationsFolder } from "./migrate.js";
import * as schema from "./schema/index.js";
import { assertLocalDatabaseUrl, testDbUrl } from "./test-db-url.js";
import { createTestDb, similarityVector } from "./test-helpers.js";

export const PERF_DB_NAME = "questlog_test_perf";
/** Raise it when what gets seeded changes: a kept database is then reseeded. */
const SEED_VERSION = 2;
const RANDOM_SEED = 681;
const DIMENSIONS = 1024;
const INSERT_BATCH = 500;
const VECTOR_INDEX = "chunks_embedding_hnsw_idx";
const LOADED_INDEXES = [VECTOR_INDEX, "chunks_content_trgm_idx"];
const LARGE_CAMPAIGN = "perf-large";
const SOURCES_PER_CAMPAIGN = 10;
const WORDS_PER_CHUNK = 8;
const VOCABULARY = 1_000;
const MIN_TIMINGS = 100;

export interface SeedSize {
	largeChunks: number;
	smallCampaigns: number;
	smallChunks: number;
}

// The large campaign has to be most of the table, or Postgres reads it through
// chunks_campaign_id_idx and sorts exactly (Docs/implementation-notes.d/T-097.md).
const FULL_SEED: SeedSize = {
	largeChunks: 40_000,
	smallCampaigns: 5,
	smallChunks: 2_000,
};

export interface SearchTiming {
	medianMs: number;
	p95Ms: number;
	/** Mean rows returned per timed search. */
	rows: number;
	timings: number;
}

export interface LoreSearchTimings {
	seed: SeedSize & { version: number };
	searches: {
		meaning: SearchTiming;
		keyword: SearchTiming;
		combined: SearchTiming;
	};
}

export interface LoreSearchOptions {
	/** A database whose name starts with `PERF_DB_NAME`: a reseed drops it. */
	databaseUrl?: string;
	size?: SeedSize;
	timings?: number;
	warmUps?: number;
	requireVectorIndex?: boolean;
	/** Awaited before each made-up query vector is returned: for slowing a search. */
	beforeQueryVector?: () => Promise<unknown>;
	onProgress?: (line: string) => void;
}

/** Linear interpolation between the two nearest values; 50 is the median. */
export function percentile(values: number[], percent: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	const at = ((sorted.length - 1) * percent) / 100;
	const low = sorted[Math.floor(at)] as number;
	const high = sorted[Math.ceil(at)] as number;
	return low + (high - low) * (at - Math.floor(at));
}

export function perfDbUrl(dbName = PERF_DB_NAME): string {
	return testDbUrl(dbName);
}

function connect(url: string): Sql {
	return postgres(url, { max: 1, onnotice: () => {} });
}

async function withClient<T>(url: string, use: (sql: Sql) => Promise<T>) {
	const sql = connect(url);
	try {
		return await use(sql);
	} finally {
		await sql.end();
	}
}

/** The server's own maintenance database, to create and drop others from. */
function adminUrl(databaseUrl: string): string {
	const url = new URL(databaseUrl);
	url.pathname = "/postgres";
	return url.toString();
}

export function postgresMajorVersion(
	databaseUrl = perfDbUrl(),
): Promise<number> {
	assertLocalDatabaseUrl(databaseUrl);
	return withClient(adminUrl(databaseUrl), async (sql) => {
		const [row] = await sql`SHOW server_version_num`;
		return Math.floor(Number(row?.server_version_num) / 10_000);
	});
}

/** mulberry32: small, seedable, and the same numbers on every machine. */
function randomFrom(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}

// Random letters, so two words share few trigrams and the keyword search
// matches a few percent of the chunks, not nearly all of them.
function vocabulary(): string[] {
	const random = randomFrom(RANDOM_SEED);
	const letter = () => String.fromCharCode(97 + Math.floor(random() * 26));
	return Array.from({ length: VOCABULARY }, () =>
		Array.from({ length: 6 + Math.floor(random() * 3) }, letter).join(""),
	);
}

const WORDS = vocabulary();

const QUERIES = Array.from({ length: 5 }, (_, i) => ({
	text: `${WORDS[i * 7]} ${WORDS[i * 7 + 1]}`,
	vector: similarityVector(i, 0.8, i + DIMENSIONS / 2),
}));

async function seed(sql: Sql, size: SeedSize) {
	const random = randomFrom(RANDOM_SEED + 1);
	const unitVector = () => {
		const values = Array.from({ length: DIMENSIONS }, () => random() * 2 - 1);
		const length = Math.hypot(...values);
		return `[${values.map((v) => (v / length).toFixed(4)).join(",")}]`;
	};
	const content = () =>
		Array.from(
			{ length: WORDS_PER_CHUNK },
			() => WORDS[Math.floor(random() * WORDS.length)],
		).join(" ");

	// Building an index once, after the load, is quicker than row by row.
	const indexes = await sql<{ indexname: string; indexdef: string }[]>`
		SELECT indexname, indexdef FROM pg_indexes
		WHERE indexname IN ${sql(LOADED_INDEXES)}`;
	for (const { indexname } of indexes) {
		await sql`DROP INDEX ${sql(indexname)}`;
	}

	const campaigns = [
		{ name: LARGE_CAMPAIGN, chunks: size.largeChunks },
		...Array.from({ length: size.smallCampaigns }, (_, i) => ({
			name: `perf-small-${i}`,
			chunks: size.smallChunks,
		})),
	];
	let written = 0;
	for (const campaign of campaigns) {
		const [{ id: campaignId } = { id: "" }] = await sql<{ id: string }[]>`
			INSERT INTO campaigns (name, theme)
			VALUES (${campaign.name}, 'fantasy') RETURNING id`;
		const sources = await sql<{ id: string }[]>`
			INSERT INTO sources ${sql(
				Array.from({ length: SOURCES_PER_CAMPAIGN }, (_, i) => ({
					campaign_id: campaignId,
					name: `${campaign.name} source ${i}`,
					type: "file",
				})),
			)} RETURNING id`;

		for (let from = 0; from < campaign.chunks; from += INSERT_BATCH) {
			const count = Math.min(INSERT_BATCH, campaign.chunks - from);
			const rows = Array.from({ length: count }, (_, i) => ({
				campaign_id: campaignId,
				source_id: sources[(from + i) % sources.length]?.id ?? null,
				content: content(),
				embedding: unitVector(),
				// Spread out, so the recency re-rank has something to do. A string:
				// drizzle's migrator leaves the client unable to send a Date.
				created_at: new Date(
					Date.UTC(2026, 0, 1) + written++ * 60_000,
				).toISOString(),
			}));
			await sql`INSERT INTO chunks ${sql(rows)}`;
		}
	}

	await sql`SET maintenance_work_mem = '1GB'`;
	for (const { indexdef } of indexes) await sql.unsafe(indexdef);
	await sql`VACUUM (ANALYZE)`;
}

/** Creates, migrates and seeds the database, or reuses it when its seed matches. */
async function prepare(
	databaseUrl: string,
	size: SeedSize,
	onProgress: (line: string) => void,
) {
	const name = new URL(databaseUrl).pathname.slice(1);
	const stamp = JSON.stringify({ version: SEED_VERSION, ...size });
	const exists = await withClient(adminUrl(databaseUrl), async (sql) => {
		const found = await sql`SELECT 1 FROM pg_database WHERE datname = ${name}`;
		return found.length > 0;
	});
	const kept =
		exists &&
		(await withClient(databaseUrl, async (sql) => {
			const [table] = await sql`SELECT to_regclass('perf_seed') AS name`;
			if (!table?.name) return false;
			const [row] = await sql`SELECT stamp FROM perf_seed`;
			return row?.stamp === stamp;
		}));

	// A stale or half-seeded database is replaced whole.
	if (!kept) {
		await withClient(adminUrl(databaseUrl), async (sql) => {
			await sql`DROP DATABASE IF EXISTS ${sql(name)} WITH (FORCE)`;
			await sql`CREATE DATABASE ${sql(name)}`;
		});
	}

	await withClient(databaseUrl, async (sql) => {
		for (const extension of REQUIRED_EXTENSIONS) {
			await sql`CREATE EXTENSION IF NOT EXISTS ${sql(extension)}`;
		}
		await migrate(drizzle(sql), { migrationsFolder });
		if (kept) return;
		onProgress(`seeding ${name}...`);
		await seed(sql, size);
		await sql`CREATE TABLE perf_seed (stamp text NOT NULL)`;
		await sql`INSERT INTO perf_seed VALUES (${stamp})`;
	});
}

/** `createTestDb` takes its address from DATABASE_URL, so it is lent ours. */
function openPerfDb(databaseUrl: string) {
	const previous = process.env.DATABASE_URL;
	process.env.DATABASE_URL = databaseUrl;
	try {
		// The combined search runs two queries at once, as the server's pool does.
		return createTestDb({ max: 4 });
	} finally {
		if (previous === undefined)
			Reflect.deleteProperty(process.env, "DATABASE_URL");
		else process.env.DATABASE_URL = previous;
	}
}

/** EXPLAINs the very statement the meaning search sends. */
async function assertVectorIndexUsed(
	client: Sql,
	search: (db: ReturnType<typeof openPerfDb>["db"]) => Promise<unknown>,
) {
	let sent: { query: string; params: unknown[] } | undefined;
	const logged = drizzle(client, {
		schema,
		logger: {
			logQuery(query, params) {
				if (query.includes("<=>")) sent = { query, params };
			},
		},
	});
	await search(logged);
	if (!sent) throw new Error("the meaning search sent no vector query");
	const { query, params } = sent;
	const plan = await client.begin(async (tx) => {
		await tx.unsafe("SET LOCAL hnsw.iterative_scan = 'relaxed_order'");
		return tx.unsafe(`EXPLAIN ${query}`, params as never[]);
	});
	const text = plan
		.map((row) => row["QUERY PLAN"])
		.join("\n")
		// A 1024-number query vector would bury the plan.
		.replace(/'\[[^\]]*\]'/g, "'[...]'");
	if (!text.includes(VECTOR_INDEX)) {
		throw new Error(
			`Postgres does not pick ${VECTOR_INDEX} for the meaning search:\n${text}`,
		);
	}
}

export async function timeLoreSearches({
	databaseUrl = perfDbUrl(),
	size = FULL_SEED,
	timings = 200,
	warmUps = 20,
	requireVectorIndex = true,
	beforeQueryVector,
	onProgress = () => {},
}: LoreSearchOptions = {}): Promise<LoreSearchTimings> {
	assertLocalDatabaseUrl(databaseUrl);
	if (!new URL(databaseUrl).pathname.startsWith(`/${PERF_DB_NAME}`)) {
		throw new Error(
			`Refusing a database not named ${PERF_DB_NAME}*: seeding drops it.`,
		);
	}
	if (timings < MIN_TIMINGS) {
		throw new Error(`A search needs at least ${MIN_TIMINGS} timings`);
	}
	await prepare(databaseUrl, size, onProgress);

	const { client, db, close } = openPerfDb(databaseUrl);
	try {
		const [campaign] = await client<{ id: string }[]>`
			SELECT id FROM campaigns WHERE name = ${LARGE_CAMPAIGN}`;
		const campaignId = campaign?.id as string;
		const limit = CONTEXT_CONFIG.defaultSearchLimit;
		const fetchFn: FetchFn = async (_url, init) => {
			const [text] = (JSON.parse(String(init?.body)) as { input: string[] })
				.input;
			await beforeQueryVector?.();
			const embedding = QUERIES.find((query) => query.text === text)?.vector;
			return Response.json({ data: [{ embedding, index: 0 }] });
		};
		const input = (query: string) => ({ campaignId, query, limit, fetchFn });

		if (requireVectorIndex) {
			for (const { text } of QUERIES) {
				await assertVectorIndexUsed(client, (logged) =>
					searchService.search(logged, input(text)),
				);
			}
		}

		const searches = {
			meaning: (query: string) => searchService.search(db, input(query)),
			keyword: (query: string) => keywordSearch(db, campaignId, query, limit),
			combined: (query: string) =>
				contextService.searchChunks(db, input(query)),
		};
		const names = Object.keys(searches) as (keyof typeof searches)[];
		const taken = Object.fromEntries(
			names.map((name) => [name, { ms: [] as number[], rows: 0 }]),
		) as Record<keyof typeof searches, { ms: number[]; rows: number }>;

		onProgress(`timing ${timings} of each search...`);
		// Taken in turns, so a busy moment falls on all three alike.
		for (let i = -warmUps; i < timings; i++) {
			const query = QUERIES[Math.abs(i) % QUERIES.length] as { text: string };
			for (const name of names) {
				const start = performance.now();
				const rows = await searches[name](query.text);
				if (i < 0) continue;
				taken[name].ms.push(performance.now() - start);
				taken[name].rows += rows.length;
			}
		}

		const result = (name: keyof typeof searches): SearchTiming => ({
			medianMs: percentile(taken[name].ms, 50),
			p95Ms: percentile(taken[name].ms, 95),
			rows: taken[name].rows / timings,
			timings,
		});
		return {
			seed: { version: SEED_VERSION, ...size },
			searches: {
				meaning: result("meaning"),
				keyword: result("keyword"),
				combined: result("combined"),
			},
		};
	} finally {
		await close();
	}
}
