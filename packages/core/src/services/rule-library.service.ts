import { RuleEntryInput, type RuleSetInput } from "@questlog/shared";
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import { ruleEntries, ruleEntryLinks, ruleSets } from "../db/schema/index.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { first } from "../lib/utils.js";
import {
	BATCH_SIZE,
	type FetchFn,
	callVoyageEmbeddings,
} from "./voyage.client.js";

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

	/**
	 * Makes a set hold exactly `entries` as its active ones, linked as `links`
	 * says (entry key to keys). Writes only what differs, and archives rather
	 * than deletes.
	 */
	async syncRuleSet(
		db: Database | Transaction,
		ruleSetId: string,
		entries: RuleEntryInput[],
		links: Map<string, string[]>,
	) {
		return db.transaction(async (tx) => {
			const stored = await tx
				.select({
					id: ruleEntries.id,
					key: ruleEntries.key,
					contentHash: ruleEntries.contentHash,
					status: ruleEntries.status,
				})
				.from(ruleEntries)
				.where(eq(ruleEntries.ruleSetId, ruleSetId));
			const storedByKey = new Map(stored.map((row) => [row.key, row]));

			// upsertEntries writes every row it is given.
			const toSave = entries.filter((entry) => {
				const row = storedByKey.get(entry.key);
				return (
					row?.contentHash !== entry.contentHash || row.status !== "active"
				);
			});
			const saved = await ruleLibraryService.upsertEntries(
				tx,
				ruleSetId,
				toSave,
			);

			const keys = new Set(entries.map((entry) => entry.key));
			const gone = stored
				.filter((row) => row.status === "active" && !keys.has(row.key))
				.map((row) => row.id);
			if (gone.length > 0) {
				await tx
					.update(ruleEntries)
					.set({ status: "archived" })
					.where(inArray(ruleEntries.id, gone));
			}

			const ids = new Map(
				[...stored, ...saved].map((row) => [row.key, row.id]),
			);
			const current = await tx
				.select({
					from: ruleEntryLinks.fromEntryId,
					to: ruleEntryLinks.toEntryId,
				})
				.from(ruleEntryLinks)
				.innerJoin(ruleEntries, eq(ruleEntries.id, ruleEntryLinks.fromEntryId))
				.where(eq(ruleEntries.ruleSetId, ruleSetId));
			const linked = new Map<string, Set<string>>();
			for (const { from, to } of current) {
				linked.set(from, (linked.get(from) ?? new Set()).add(to));
			}
			for (const key of keys) {
				const from = ids.get(key) as string;
				// A link to an entry that isn't in `entries` is dropped.
				const wanted = new Set(
					(links.get(key) ?? [])
						.filter((to) => keys.has(to))
						.map((to) => ids.get(to) as string),
				);
				const has = linked.get(from) ?? new Set<string>();
				if (
					wanted.size !== has.size ||
					[...wanted].some((id) => !has.has(id))
				) {
					await ruleLibraryService.setLinks(tx, from, [...wanted]);
				}
			}

			const added = toSave.filter((e) => !storedByKey.has(e.key)).length;
			return {
				added,
				changed: toSave.length - added,
				archived: gone.length,
				unchanged: entries.length - toSave.length,
			};
		});
	},

	/**
	 * Embeds every active entry of every set that has no embedding. Each batch
	 * is saved as it arrives, so a failed run carries on where it stopped. Call
	 * it outside a transaction.
	 */
	async indexMissing(db: Database, { fetchFn }: { fetchFn?: FetchFn } = {}) {
		const missing = and(
			eq(ruleEntries.status, "active"),
			isNull(ruleEntries.embedding),
		);
		const pending = await db
			.select({
				id: ruleEntries.id,
				name: ruleEntries.name,
				otherNames: ruleEntries.otherNames,
				text: ruleEntries.text,
				contentHash: ruleEntries.contentHash,
			})
			.from(ruleEntries)
			.where(missing)
			.orderBy(asc(ruleEntries.key));

		let indexed = 0;
		for (let i = 0; i < pending.length; i += BATCH_SIZE) {
			const batch = pending.slice(i, i + BATCH_SIZE);
			const result = await callVoyageEmbeddings({
				input: batch.map(
					(e) => `${[e.name, ...e.otherNames].join(", ")}\n\n${e.text}`,
				),
				inputType: "document",
				fetchFn,
			});
			if (!result) break;

			const embeddings = new Map(
				result.data.map((d) => [d.index, d.embedding]),
			);
			const answered = batch.map((entry, index) => {
				const embedding = embeddings.get(index);
				if (!embedding) {
					throw new Error(`Voyage returned no embedding for "${entry.name}"`);
				}
				return { ...entry, embedding };
			});
			for (const { id, contentHash, embedding } of answered) {
				const rows = await db
					.update(ruleEntries)
					.set({ embedding })
					// An embedding must never describe older text.
					.where(
						and(
							eq(ruleEntries.id, id),
							eq(ruleEntries.contentHash, contentHash),
						),
					)
					.returning({ id: ruleEntries.id });
				indexed += rows.length;
			}
		}

		const [left] = await db
			.select({ count: count() })
			.from(ruleEntries)
			.where(missing);
		return { indexed, left: left?.count ?? 0 };
	},
};
