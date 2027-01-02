import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { desc, lt } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { accessPassphrases } from "../db/schema/index.js";

/** The number of the server's current passphrase, as the routes ask for it. */
export type PassphraseGeneration = () => Promise<number>;

// Slow and salted on purpose (Docs/wiki/Website-sign-in.md). Node's default
// `maxmem` is too small for this N.
const SCRYPT_OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const HASH_BYTES = 32;

function hashPassphrase(passphrase: string, salt: string) {
	return new Promise<Buffer>((resolve, reject) => {
		scrypt(passphrase, salt, HASH_BYTES, SCRYPT_OPTIONS, (error, hash) =>
			error ? reject(error) : resolve(hash),
		);
	});
}

async function latestRow(db: Database) {
	const rows = await db
		.select()
		.from(accessPassphrases)
		.orderBy(desc(accessPassphrases.generation))
		.limit(1);
	return rows[0];
}

/** The driver's own message carries the query's values, so only its code is passed on. */
function withoutQueryValues(error: unknown): never {
	const code = (error as { cause?: { code?: string } }).cause?.code;
	throw new Error(`Could not record the passphrase (${code ?? "unknown"})`);
}

export const oauthPassphraseService = {
	async latestGeneration(db: Database) {
		return (await latestRow(db))?.generation ?? 1;
	},

	/** Records the passphrase under the next number if it isn't the latest one. */
	async currentGeneration(
		db: Database,
		passphrase: string | undefined,
	): Promise<number> {
		// None configured isn't a change, and nobody can sign in then.
		if (!passphrase) return oauthPassphraseService.latestGeneration(db);

		const latest = await latestRow(db);
		if (
			latest &&
			timingSafeEqual(
				await hashPassphrase(passphrase, latest.salt),
				Buffer.from(latest.hash, "base64url"),
			)
		) {
			return latest.generation;
		}

		const generation = (latest?.generation ?? 0) + 1;
		const salt = randomBytes(16).toString("base64url");
		const hash = (await hashPassphrase(passphrase, salt)).toString("base64url");
		const inserted = await db
			.insert(accessPassphrases)
			.values({ generation, salt, hash })
			.onConflictDoNothing()
			.returning({ generation: accessPassphrases.generation })
			.catch(withoutQueryValues);
		// Another server took this number first: compare with what it stored.
		if (inserted.length === 0) {
			return oauthPassphraseService.currentGeneration(db, passphrase);
		}

		await db
			.delete(accessPassphrases)
			.where(lt(accessPassphrases.generation, generation));
		return generation;
	},
};
