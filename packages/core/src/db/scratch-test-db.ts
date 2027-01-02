import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { REQUIRED_EXTENSIONS, migrationsFolder } from "./migrate.js";
import * as schema from "./schema/index.js";
import { resolveLocalTestDbUrl } from "./test-db-url.js";

// Apart from test-helpers.ts because migrate.ts loads the repo's .env, and so
// a real Voyage key, into whatever imports it.

/** A freshly migrated database of one test file's own; `drop` removes it. */
export async function createScratchTestDb() {
	const name = `questlog_scratch_${crypto.randomUUID().replaceAll("-", "")}`;
	const url = new URL(resolveLocalTestDbUrl());
	const admin = postgres(url.href, { max: 1 });
	await admin.unsafe(`CREATE DATABASE "${name}"`);
	url.pathname = `/${name}`;
	const client = postgres(url.href, { max: 1, onnotice: () => {} });
	const db = drizzle(client, { schema });

	const drop = async () => {
		try {
			await client.end();
			await admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
		} finally {
			await admin.end();
		}
	};

	try {
		for (const extension of REQUIRED_EXTENSIONS) {
			await db.execute(
				sql`CREATE EXTENSION IF NOT EXISTS ${sql.identifier(extension)}`,
			);
		}
		await migrate(db, { migrationsFolder });
	} catch (error) {
		await drop();
		throw error;
	}

	return { db, client, url: url.href, drop };
}
