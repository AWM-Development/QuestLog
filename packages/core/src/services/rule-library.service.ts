import { RuleEntryInput, type RuleSetInput } from "@questlog/shared";
import { eq, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import { ruleEntries, ruleEntryLinks, ruleSets } from "../db/schema/index.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { first } from "../lib/utils.js";

const UPSERT_GROUP_SIZE = 500;

/** Parses every entry before any is written, so a bad one writes nothing. */
function parseEntries(entries: RuleEntryInput[]) {
	const keys = new Set<string>();
	return entries.map((entry) => {
		const parsed = RuleEntryInput.safeParse(entry);
		if (!parsed.success) {
			throw new ValidationError(
				`Invalid rule entry "${entry.key}": ${parsed.error.message}`,
			);
		}
		if (keys.has(parsed.data.key)) {
			throw new ValidationError(
				`Rule entry key "${parsed.data.key}" occurs twice`,
			);
		}
		keys.add(parsed.data.key);
		return parsed.data;
	});
}

export const ruleLibraryService = {
	async getOrCreateRuleSet(db: Database | Transaction, input: RuleSetInput) {
		await db
			.insert(ruleSets)
			.values(input)
			.onConflictDoNothing({ target: ruleSets.key });
		return first(
			await db.select().from(ruleSets).where(eq(ruleSets.key, input.key)),
		);
	},

	async getEntryById(db: Database | Transaction, id: string) {
		const rows = await db
			.select()
			.from(ruleEntries)
			.where(eq(ruleEntries.id, id));
		if (rows.length === 0) {
			throw new NotFoundError("RuleEntry", id);
		}
		return first(rows);
	},

	async upsertEntries(
		db: Database | Transaction,
		ruleSetId: string,
		entries: RuleEntryInput[],
	) {
		const values = parseEntries(entries).map((entry) => ({
			...entry,
			ruleSetId,
		}));
		return db.transaction(async (tx) => {
			const saved: (typeof ruleEntries.$inferSelect)[] = [];
			for (let i = 0; i < values.length; i += UPSERT_GROUP_SIZE) {
				const rows = await tx
					.insert(ruleEntries)
					.values(values.slice(i, i + UPSERT_GROUP_SIZE))
					.onConflictDoUpdate({
						target: [ruleEntries.ruleSetId, ruleEntries.key],
						set: {
							kind: sql`excluded.kind`,
							name: sql`excluded.name`,
							otherNames: sql`excluded.other_names`,
							text: sql`excluded.text`,
							fields: sql`excluded.fields`,
							contentHash: sql`excluded.content_hash`,
							// An embedding must never describe older text.
							embedding: sql`CASE WHEN ${ruleEntries.contentHash} = excluded.content_hash THEN ${ruleEntries.embedding} END`,
							status: "active",
							updatedAt: new Date(),
						},
					})
					.returning();
				saved.push(...rows);
			}
			return saved;
		});
	},

	async setLinks(
		db: Database | Transaction,
		fromEntryId: string,
		toEntryIds: string[],
	) {
		await db.transaction(async (tx) => {
			await tx
				.delete(ruleEntryLinks)
				.where(eq(ruleEntryLinks.fromEntryId, fromEntryId));
			const links = [...new Set(toEntryIds)].map((toEntryId) => ({
				fromEntryId,
				toEntryId,
			}));
			if (links.length > 0) {
				await tx.insert(ruleEntryLinks).values(links);
			}
		});
	},

	async getLinks(db: Database | Transaction, entryId: string) {
		const to = await db
			.select({ id: ruleEntryLinks.toEntryId })
			.from(ruleEntryLinks)
			.where(eq(ruleEntryLinks.fromEntryId, entryId));
		const from = await db
			.select({ id: ruleEntryLinks.fromEntryId })
			.from(ruleEntryLinks)
			.where(eq(ruleEntryLinks.toEntryId, entryId));
		return { to: to.map((row) => row.id), from: from.map((row) => row.id) };
	},
};
