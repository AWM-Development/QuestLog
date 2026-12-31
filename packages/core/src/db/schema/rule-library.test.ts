import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { REQUIRED_EXTENSIONS, migrationsFolder } from "../migrate.js";
import { resolveLocalTestDbUrl } from "../test-db-url.js";
import { createTestDb } from "../test-helpers.js";

const { client, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("rules library schema", () => {
	it("has exactly one homebrew set after migrating an empty database", async () => {
		const name = `questlog_empty_${crypto.randomUUID().replaceAll("-", "")}`;
		await client.unsafe(`CREATE DATABASE "${name}"`);
		try {
			const url = new URL(resolveLocalTestDbUrl());
			url.pathname = `/${name}`;
			const empty = postgres(url.href, { max: 1, onnotice: () => {} });
			try {
				const db = drizzle(empty);
				for (const extension of REQUIRED_EXTENSIONS) {
					await db.execute(
						sql`CREATE EXTENSION IF NOT EXISTS ${sql.identifier(extension)}`,
					);
				}
				await migrate(db, { migrationsFolder });

				const sets = await empty.unsafe(
					"SELECT key, name, kind, status FROM rule_sets",
				);
				expect([...sets]).toEqual([
					{
						key: "homebrew",
						name: "Homebrew",
						kind: "homebrew",
						status: "active",
					},
				]);
			} finally {
				await empty.end();
			}
		} finally {
			await client.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
		}
	}, 60_000);

	it("has the trigram and cosine indexes", async () => {
		const rows = await client.unsafe<{ indexname: string; indexdef: string }[]>(
			"SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'rule_entries'",
		);
		const defs = new Map(rows.map((row) => [row.indexname, row.indexdef]));

		expect(defs.get("rule_entries_name_trgm_idx")).toContain("gin_trgm_ops");
		expect(defs.get("rule_entries_text_trgm_idx")).toContain("gin_trgm_ops");
		expect(defs.get("rule_entries_embedding_hnsw_idx")).toContain(
			"vector_cosine_ops",
		);
	});
});
