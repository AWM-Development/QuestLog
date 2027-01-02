import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { accessPassphrases } from "../db/schema/index.js";
import { createTestDb } from "../db/test-helpers.js";
import { oauthPassphraseService } from "./oauth-passphrase.service.js";

const { currentGeneration, latestGeneration } = oauthPassphraseService;
const { db, close } = createTestDb();

// Each test runs several hashes that are slow on purpose, slower on a loaded runner.
const HASHING_TIMEOUT_MS = 30_000;

beforeEach(async () => {
	await db.execute(sql`BEGIN`);
});

afterEach(async () => {
	await db.execute(sql`ROLLBACK`);
});

afterAll(async () => {
	await close();
});

describe("oauthPassphraseService", { timeout: HASHING_TIMEOUT_MS }, () => {
	it("keeps one number and one row for the same passphrase", async () => {
		expect(await currentGeneration(db, "alpha")).toBe(1);
		expect(await currentGeneration(db, "alpha")).toBe(1);
		expect(await db.select().from(accessPassphrases)).toHaveLength(1);
	});

	it("moves to the next number for another passphrase, an earlier one included", async () => {
		await currentGeneration(db, "alpha");

		expect(await currentGeneration(db, "beta")).toBe(2);
		expect(await currentGeneration(db, "alpha")).toBe(3);
		const rows = await db.select().from(accessPassphrases);
		expect(rows.map((row) => row.generation)).toEqual([3]);
	});

	it.each([undefined, ""])(
		"gives the latest number when the passphrase is %o",
		async (none) => {
			expect(await currentGeneration(db, none)).toBe(1);
			expect(await db.select().from(accessPassphrases)).toHaveLength(0);

			await currentGeneration(db, "alpha");
			await currentGeneration(db, "beta");

			expect(await currentGeneration(db, none)).toBe(2);
			expect(await latestGeneration(db)).toBe(2);
		},
	);

	it("stores neither the passphrase nor a fast hash of it", async () => {
		await currentGeneration(db, "alpha-passphrase");

		const stored = JSON.stringify(await db.select().from(accessPassphrases));
		expect(stored).not.toContain("alpha-passphrase");
		const digest = createHash("sha256").update("alpha-passphrase");
		for (const encoding of ["hex", "base64", "base64url"] as const) {
			expect(stored).not.toContain(digest.copy().digest(encoding));
		}
	});

	it("keeps the values it tried to store out of a failure's message", async () => {
		await db.execute(sql`SET TRANSACTION READ ONLY`);

		await expect(currentGeneration(db, "alpha")).rejects.toThrow(
			/^Could not record the passphrase \(25006\)$/,
		);
	});
});

// Commits, on connections of its own, so it cleans up after itself.
describe(
	"oauthPassphraseService on two connections",
	{ timeout: HASHING_TIMEOUT_MS },
	() => {
		const first = createTestDb();
		const second = createTestDb();

		afterAll(async () => {
			await first.db.delete(accessPassphrases);
			await Promise.all([first.close(), second.close()]);
		});

		it("agrees on one number for a new passphrase", async () => {
			await currentGeneration(first.db, "alpha");

			const numbers = await Promise.all([
				currentGeneration(first.db, "beta"),
				currentGeneration(second.db, "beta"),
			]);

			expect(numbers).toEqual([2, 2]);
			expect(await first.db.select().from(accessPassphrases)).toHaveLength(1);
		});
	},
);
