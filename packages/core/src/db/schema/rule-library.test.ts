import { afterAll, describe, expect, it } from "vitest";
import { createScratchTestDb } from "../scratch-test-db.js";
import { createTestDb } from "../test-helpers.js";

const { client, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("rules library schema", () => {
	it("has exactly one homebrew set after migrating an empty database", async () => {
		const empty = await createScratchTestDb();
		try {
			const sets = await empty.client.unsafe(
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
			await empty.drop();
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
