import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Database } from "../db/index.js";
import * as schema from "../db/schema/index.js";
import { testDbUrl } from "../db/test-db-url.js";
import { ruleLibraryService } from "../services/rule-library.service.js";
import type { FetchFn } from "../services/voyage.client.js";
import { SRD_RULE_SET, parseSrd } from "./srd-5.1.js";

// This file is bundled on its own: it must not import a file with its own
// `import.meta.url` guard, such as db/migrate.ts.

/** Fills the rules library from the committed source and indexes what lacks an index. */
export async function loadCompendium(
	db: Database,
	{ fetchFn }: { fetchFn?: FetchFn } = {},
) {
	const set = await ruleLibraryService.getOrCreateRuleSet(db, SRD_RULE_SET);
	const { entries, links } = parseSrd();
	const changes = await ruleLibraryService.syncRuleSet(
		db,
		set.id,
		entries,
		links,
	);

	const byKind = new Map<string, number>();
	for (const { kind } of entries) {
		byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
	}
	console.log(
		`${set.name}: ${[...byKind].map(([kind, n]) => `${n} ${kind}`).join(", ")}`,
	);
	console.log(
		`Added ${changes.added}, changed ${changes.changed}, archived ${changes.archived}, unchanged ${changes.unchanged}`,
	);

	const { indexed, left } = await ruleLibraryService.indexMissing(db, {
		fetchFn,
	});
	if (left > 0 && !fetchFn && !process.env.VOYAGE_API_KEY) {
		console.log(
			`${left} entries saved without an index: VOYAGE_API_KEY is not set`,
		);
		return;
	}
	console.log(`Indexed ${indexed}`);
	if (left > 0) console.log(`${left} still without an index: run this again`);
}

async function main() {
	// Here, not at module scope: a test that imports this file must not get the
	// repo's real Voyage key. The path is relative to the working directory.
	dotenv.config({ path: "../../.env" });
	const client = postgres(process.env.DATABASE_URL ?? testDbUrl("questlog"), {
		max: 1,
	});
	try {
		await loadCompendium(drizzle(client, { schema }));
	} finally {
		await client.end();
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	main().catch((err) => {
		console.error("Loading the rules library failed:", err);
		process.exit(1);
	});
}
