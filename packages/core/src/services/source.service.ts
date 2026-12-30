import type { SourceStatus } from "@questlog/shared";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/index.js";
import {
	chunkCorrections,
	chunks,
	entities,
	sources,
	writeRequests,
} from "../db/schema/index.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { first } from "../lib/utils.js";
import { liveCampaignChunks } from "./search.service.js";

export interface CreateSourceInput {
	campaignId: string;
	name: string;
	type: string;
	mimeType?: string | null;
	sizeBytes: number | null;
	hash: string | null;
}

const PROCESSING_STATUSES = ["extracting", "chunking", "embedding"];
// An older processing status means the ingest crashed, so it can be cleaned up.
const STUCK_AFTER_MS = 60 * 60 * 1000;

const inCampaign = (campaignId: string, id: string) =>
	and(eq(sources.id, id), eq(sources.campaignId, campaignId));

function assertNotProcessing(source: typeof sources.$inferSelect) {
	if (
		PROCESSING_STATUSES.includes(source.status) &&
		Date.now() - source.updatedAt.getTime() < STUCK_AFTER_MS
	) {
		throw new ValidationError(
			`Source ${source.id} is still being processed (status: ${source.status}); try again once it finishes`,
		);
	}
}

/**
 * Corrections whose replacement text is in this source. One that only
 * superseded chunks here is not among them.
 */
function findCorrections(
	db: Database | Transaction,
	source: { id: string; campaignId: string },
) {
	return db
		.select({
			id: chunkCorrections.id,
			correctionText: chunkCorrections.correctionText,
			createdAt: chunkCorrections.createdAt,
		})
		.from(chunkCorrections)
		.where(
			and(
				eq(chunkCorrections.campaignId, source.campaignId),
				sql`exists (select 1 from ${chunks} where ${chunks.sourceId} = ${source.id} and ${chunkCorrections.createdChunkIds} @> jsonb_build_array(${chunks.id}))`,
			),
		)
		.orderBy(asc(chunkCorrections.createdAt));
}

/** The one deletion routine; returns undefined when nothing matches `where`. */
async function deleteSource(
	db: Database | Transaction,
	where: ReturnType<typeof inCampaign>,
	expectedCorrectionIds?: string[],
) {
	return db.transaction(async (tx) => {
		// The lock holds off new chunks and entities naming this source (their
		// FK check waits on it), so the reads below stay complete.
		const [source] = await tx.select().from(sources).where(where).for("update");
		if (!source) return undefined;
		assertNotProcessing(source);

		const corrections = await findCorrections(tx, source);
		const removedCorrectionIds = corrections.map((c) => c.id);
		if (
			expectedCorrectionIds &&
			removedCorrectionIds.some((id) => !expectedCorrectionIds.includes(id))
		) {
			throw new ValidationError(
				"A correction was added to this source after the preview. Run delete_source again to see it.",
			);
		}
		if (removedCorrectionIds.length > 0) {
			await tx
				.delete(chunkCorrections)
				.where(inArray(chunkCorrections.id, removedCorrectionIds));
		}

		const unlinked = await tx
			.update(entities)
			// Keeps $onUpdate from touching updatedAt: only the link changes.
			.set({ sourceId: null, updatedAt: sql`${entities.updatedAt}` })
			.where(eq(entities.sourceId, source.id))
			.returning({ id: entities.id });

		await tx
			.update(writeRequests)
			.set({ expiresAt: new Date() })
			.where(
				and(
					eq(writeRequests.campaignId, source.campaignId),
					isNull(writeRequests.claimedAt),
					isNull(writeRequests.confirmedAt),
					sql`${writeRequests.payload}->>'sourceId' = ${source.id}`,
				),
			);

		const deletedChunks = await tx
			.delete(chunks)
			.where(eq(chunks.sourceId, source.id))
			.returning({ id: chunks.id });
		await tx.delete(sources).where(eq(sources.id, source.id));

		return {
			id: source.id,
			name: source.name,
			storageKey: source.storageKey,
			chunkCount: deletedChunks.length,
			unlinkedEntityIds: unlinked.map((e) => e.id),
			removedCorrectionIds,
		};
	});
}

export const sourceService = {
	/**
	 * Create a source record when a file is uploaded.
	 * The upload route populates hash from the file content (SHA-256).
	 */
	async create(db: Database | Transaction, input: CreateSourceInput) {
		const rows = await db
			.insert(sources)
			.values({
				campaignId: input.campaignId,
				name: input.name,
				type: input.type,
				mimeType: input.mimeType ?? null,
				sizeBytes: input.sizeBytes ?? null,
				hash: input.hash ?? null,
				status: "pending",
			})
			.returning();
		return first(rows);
	},

	/**
	 * Create a source record for pasted text.
	 * Content is stored in metadata.content for Task 2.2 to process.
	 */
	async createFromText(
		db: Database,
		input: { campaignId: string; name: string; content: string },
	) {
		const rows = await db
			.insert(sources)
			.values({
				campaignId: input.campaignId,
				name: input.name,
				type: "paste",
				status: "pending",
				metadata: { content: input.content },
			})
			.returning();
		return first(rows);
	},

	/**
	 * Append text onto a `pending` source's `metadata.content` (multi-call
	 * chunked ingestion — T-065). Throws if processing has already started,
	 * since appending after extraction has begun would race processSource's
	 * read of that same field.
	 */
	async appendContent(db: Database, id: string, content: string) {
		const existing = await this.getByIdUnscoped(db, id);
		if (existing.status !== "pending") {
			throw new ValidationError(
				`Source ${id} is not pending (status: ${existing.status}); cannot append content`,
			);
		}
		const currentContent =
			typeof existing.metadata?.content === "string"
				? existing.metadata.content
				: "";
		const rows = await db
			.update(sources)
			.set({
				metadata: {
					...(existing.metadata ?? {}),
					content: currentContent + content,
				},
			})
			.where(eq(sources.id, id))
			.returning();
		return first(rows);
	},

	/** List all sources for a campaign, ordered by createdAt desc. */
	async listByCampaign(db: Database, campaignId: string) {
		return db
			.select()
			.from(sources)
			.where(eq(sources.campaignId, campaignId))
			.orderBy(desc(sources.createdAt));
	},

	/**
	 * Get a single source by ID with no campaign scope — trusted-internal
	 * callers only. MCP tool handlers must use {@link getByIdForCampaign}
	 * instead (T-068; `.claude/rules/mcp.md`).
	 */
	async getByIdUnscoped(db: Database, id: string) {
		const rows = await db.select().from(sources).where(eq(sources.id, id));
		if (rows.length === 0) {
			throw new NotFoundError("Source", id);
		}
		return first(rows);
	},

	/**
	 * Get a single source by ID scoped to a campaign, throwing NotFoundError
	 * if absent or owned by a different campaign — same shape as
	 * entityService.getById, for callers taking untrusted external input
	 * (e.g. an MCP tool) rather than an internally-sourced id.
	 */
	async getByIdForCampaign(db: Database, campaignId: string, id: string) {
		const rows = await db
			.select()
			.from(sources)
			.where(inCampaign(campaignId, id));
		if (rows.length === 0) {
			throw new NotFoundError("Source", id);
		}
		return first(rows);
	},

	/**
	 * Campaign-scoped ids of chunks under a source that are not already
	 * superseded — the target set `correct_lore` previews (T-075 / G-014).
	 */
	async listNonSupersededChunkIdsForSource(
		db: Database,
		campaignId: string,
		sourceId: string,
	): Promise<string[]> {
		await this.getByIdForCampaign(db, campaignId, sourceId);
		const rows = await db
			.select({ id: chunks.id })
			.from(chunks)
			.where(
				and(eq(chunks.sourceId, sourceId), liveCampaignChunks(campaignId)),
			);
		return rows.map((row) => row.id);
	},

	/** Update source status, optionally merging metadata. */
	async updateStatus(
		db: Database,
		id: string,
		status: SourceStatus,
		metadata?: Record<string, unknown>,
	) {
		const set: Record<string, unknown> = { status };
		if (metadata) {
			const existing = await this.getByIdUnscoped(db, id);
			set.metadata = { ...(existing.metadata ?? {}), ...metadata };
		}
		const rows = await db
			.update(sources)
			.set(set)
			.where(eq(sources.id, id))
			.returning();
		if (rows.length === 0) {
			throw new NotFoundError("Source", id);
		}
		return first(rows);
	},

	/** Set the storage key after file upload. */
	async setStorageKey(db: Database, id: string, storageKey: string) {
		await db.update(sources).set({ storageKey }).where(eq(sources.id, id));
	},

	/**
	 * Check for a duplicate: same campaignId + hash.
	 * Returns null if no duplicate found.
	 */
	async findDuplicate(db: Database, campaignId: string, hash: string) {
		const rows = await db
			.select()
			.from(sources)
			.where(and(eq(sources.campaignId, campaignId), eq(sources.hash, hash)));
		return rows.length > 0 ? first(rows) : null;
	},

	/**
	 * Permanently delete a source with its chunks and the corrections attached
	 * to them. Entities stay, unlinked. The stored file is the caller's to
	 * remove, after commit. With `expectedCorrectionIds`, throws rather than
	 * remove a correction the caller has not seen.
	 */
	async delete(
		db: Database | Transaction,
		input: {
			campaignId: string;
			id: string;
			expectedCorrectionIds?: string[];
		},
	) {
		const deleted = await deleteSource(
			db,
			inCampaign(input.campaignId, input.id),
			input.expectedCorrectionIds,
		);
		if (!deleted) throw new NotFoundError("Source", input.id);
		return deleted;
	},

	/** {@link delete} for trusted-internal callers; a missing source is a no-op. */
	async deleteUnscoped(db: Database | Transaction, id: string) {
		await deleteSource(db, eq(sources.id, id));
	},

	/** What {@link delete} would remove, throwing as it would. Writes nothing. */
	async previewDelete(db: Database, input: { campaignId: string; id: string }) {
		const source = await this.getByIdForCampaign(
			db,
			input.campaignId,
			input.id,
		);
		assertNotProcessing(source);

		const [chunkRows] = await db
			.select({ count: count() })
			.from(chunks)
			.where(eq(chunks.sourceId, source.id));
		const linked = await db
			.select({ id: entities.id, name: entities.name, type: entities.type })
			.from(entities)
			.where(eq(entities.sourceId, source.id))
			.orderBy(asc(entities.name));

		return {
			source: {
				id: source.id,
				name: source.name,
				type: source.type,
				status: source.status,
				createdAt: source.createdAt,
			},
			chunkCount: chunkRows?.count ?? 0,
			entities: linked,
			corrections: await findCorrections(db, source),
		};
	},

	/**
	 * Replace an existing source with a new one of the same name.
	 * Deletes the old record and creates the new one atomically.
	 */
	async replace(db: Database, oldId: string, newInput: CreateSourceInput) {
		return db.transaction(async (tx) => {
			await this.deleteUnscoped(tx, oldId);
			return this.create(tx, newInput);
		});
	},
};
