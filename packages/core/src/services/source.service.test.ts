import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Database, Transaction } from "../db/index.js";
import {
	chunkCorrections,
	chunks,
	entities,
	sources,
	writeRequests,
} from "../db/schema/index.js";
import { createTestDb, deleteCampaignTree } from "../db/test-helpers.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { entityService } from "./entity.service.js";
import { sourceService } from "./source.service.js";
import { writeRequestService } from "./write-request.service.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

// Delete and replace open their own transactions, so these tests use real rows
// cleaned up per campaign rather than a raw BEGIN/ROLLBACK wrapper.
describe("sourceService", () => {
	let campaignId: string;
	let campaignIds: string[];

	async function createCampaign(name: string) {
		const campaign = await campaignService.create(db, {
			name,
			theme: "fantasy",
		});
		campaignIds.push(campaign.id);
		return campaign;
	}

	beforeEach(async () => {
		campaignIds = [];
		campaignId = (await createCampaign("Test Campaign")).id;
	});

	afterEach(async () => {
		for (const id of campaignIds) await deleteCampaignTree(db, id);
	});

	describe("create", () => {
		it("creates a source with required fields", async () => {
			const result = await sourceService.create(db, {
				campaignId,
				name: "worldbuilding.pdf",
				type: "pdf",
				sizeBytes: 1024,
				hash: "abc123",
			});

			expect(result.id).toBeDefined();
			expect(result.campaignId).toBe(campaignId);
			expect(result.name).toBe("worldbuilding.pdf");
			expect(result.type).toBe("pdf");
			expect(result.sizeBytes).toBe(1024);
			expect(result.hash).toBe("abc123");
			expect(result.status).toBe("pending");
			expect(result.createdAt).toBeInstanceOf(Date);
		});

		it("creates a source with null hash (e.g. pasted text)", async () => {
			const result = await sourceService.create(db, {
				campaignId,
				name: "notes",
				type: "paste",
				sizeBytes: null,
				hash: null,
			});

			expect(result.hash).toBeNull();
			expect(result.sizeBytes).toBeNull();
		});
	});

	describe("createFromText", () => {
		it("creates a source from pasted text with content in metadata", async () => {
			const result = await sourceService.createFromText(db, {
				campaignId,
				name: "NPC backstories",
				content: "Aldric is a grizzled veteran...",
			});

			expect(result.id).toBeDefined();
			expect(result.name).toBe("NPC backstories");
			expect(result.type).toBe("paste");
			expect(result.status).toBe("pending");
			expect(result.metadata?.content).toBe("Aldric is a grizzled veteran...");
			expect(result.hash).toBeNull();
		});
	});

	describe("appendContent", () => {
		it("concatenates onto the existing metadata.content of a pending source", async () => {
			const created = await sourceService.createFromText(db, {
				campaignId,
				name: "Chunked Primer",
				content: "Part one. ",
			});

			const updated = await sourceService.appendContent(
				db,
				created.id,
				"Part two.",
			);

			expect(updated.metadata?.content).toBe("Part one. Part two.");
			expect(updated.status).toBe("pending");
		});

		it("throws when the source is not pending", async () => {
			const created = await sourceService.createFromText(db, {
				campaignId,
				name: "Already Processing",
				content: "Some content.",
			});
			await sourceService.updateStatus(db, created.id, "done");

			await expect(
				sourceService.appendContent(db, created.id, "More content."),
			).rejects.toThrow();
		});
	});

	describe("listByCampaign", () => {
		it("returns sources for the campaign ordered by createdAt desc", async () => {
			// Use explicit timestamps because Postgres pins NOW() to the transaction
			// start time — two inserts in the same transaction get identical timestamps.
			await db.execute(
				sql`INSERT INTO sources (id, campaign_id, name, type, status, created_at, updated_at)
            VALUES (gen_random_uuid(), ${campaignId}, 'first.txt', 'text', 'pending',
                    NOW() - INTERVAL '2 seconds', NOW() - INTERVAL '2 seconds')`,
			);
			await db.execute(
				sql`INSERT INTO sources (id, campaign_id, name, type, status, created_at, updated_at)
            VALUES (gen_random_uuid(), ${campaignId}, 'second.txt', 'text', 'pending',
                    NOW(), NOW())`,
			);

			const results = await sourceService.listByCampaign(db, campaignId);

			expect(results).toHaveLength(2);
			// Most recently created should come first
			expect(results[0]?.name).toBe("second.txt");
			expect(results[1]?.name).toBe("first.txt");
		});

		it("only returns sources for the requested campaign", async () => {
			const otherCampaign = await createCampaign("Other Campaign");
			await sourceService.create(db, {
				campaignId,
				name: "mine.txt",
				type: "text",
				sizeBytes: 10,
				hash: "h1",
			});
			await sourceService.create(db, {
				campaignId: otherCampaign.id,
				name: "theirs.txt",
				type: "text",
				sizeBytes: 10,
				hash: "h2",
			});

			const results = await sourceService.listByCampaign(db, campaignId);

			expect(results).toHaveLength(1);
			expect(results[0]?.name).toBe("mine.txt");
		});
	});

	describe("getByIdUnscoped", () => {
		it("returns the source when it exists", async () => {
			const created = await sourceService.create(db, {
				campaignId,
				name: "test.md",
				type: "markdown",
				sizeBytes: 500,
				hash: "deadbeef",
			});

			const found = await sourceService.getByIdUnscoped(db, created.id);
			expect(found.id).toBe(created.id);
			expect(found.name).toBe("test.md");
		});

		it("throws NotFoundError for non-existent id", async () => {
			const fakeId = "00000000-0000-0000-0000-000000000000";
			await expect(sourceService.getByIdUnscoped(db, fakeId)).rejects.toThrow(
				NotFoundError,
			);
		});
	});

	describe("getByIdForCampaign", () => {
		it("returns the source when it belongs to the given campaign", async () => {
			const created = await sourceService.create(db, {
				campaignId,
				name: "test.md",
				type: "markdown",
				sizeBytes: 500,
				hash: "deadbeef",
			});

			const found = await sourceService.getByIdForCampaign(
				db,
				campaignId,
				created.id,
			);
			expect(found.id).toBe(created.id);
			expect(found.name).toBe("test.md");
		});

		it("throws NotFoundError for a source owned by a different campaign", async () => {
			const otherCampaign = await createCampaign("Other Campaign");
			const created = await sourceService.create(db, {
				campaignId: otherCampaign.id,
				name: "theirs.txt",
				type: "text",
				sizeBytes: 10,
				hash: "h1",
			});

			await expect(
				sourceService.getByIdForCampaign(db, campaignId, created.id),
			).rejects.toThrow(NotFoundError);
		});

		it("throws NotFoundError for non-existent id", async () => {
			const fakeId = "00000000-0000-0000-0000-000000000000";
			await expect(
				sourceService.getByIdForCampaign(db, campaignId, fakeId),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("updateStatus", () => {
		it("updates the status and returns the updated source", async () => {
			const created = await sourceService.create(db, {
				campaignId,
				name: "file.txt",
				type: "text",
				sizeBytes: 100,
				hash: "h",
			});

			const updated = await sourceService.updateStatus(
				db,
				created.id,
				"extracting",
			);
			expect(updated.status).toBe("extracting");

			const done = await sourceService.updateStatus(db, created.id, "done");
			expect(done.status).toBe("done");
		});

		it("throws NotFoundError for non-existent id", async () => {
			const fakeId = "00000000-0000-0000-0000-000000000000";
			await expect(
				sourceService.updateStatus(db, fakeId, "done"),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("findDuplicate", () => {
		it("returns the existing source when hash matches", async () => {
			const created = await sourceService.create(db, {
				campaignId,
				name: "original.txt",
				type: "text",
				sizeBytes: 100,
				hash: "matching-hash",
			});

			const found = await sourceService.findDuplicate(
				db,
				campaignId,
				"matching-hash",
			);
			expect(found).not.toBeNull();
			expect(found?.id).toBe(created.id);
		});

		it("returns null when no duplicate exists", async () => {
			const found = await sourceService.findDuplicate(
				db,
				campaignId,
				"nonexistent-hash",
			);
			expect(found).toBeNull();
		});

		it("does not return a match from a different campaign", async () => {
			const otherCampaign = await createCampaign("Other Campaign");
			await sourceService.create(db, {
				campaignId: otherCampaign.id,
				name: "file.txt",
				type: "text",
				sizeBytes: 50,
				hash: "shared-hash",
			});

			const found = await sourceService.findDuplicate(
				db,
				campaignId,
				"shared-hash",
			);
			expect(found).toBeNull();
		});
	});

	async function createSource(owner = campaignId) {
		return sourceService.create(db, {
			campaignId: owner,
			name: "primer.md",
			type: "markdown",
			sizeBytes: 10,
			hash: null,
		});
	}

	async function createChunk(sourceId: string | null) {
		const [chunk] = await db
			.insert(chunks)
			.values({ campaignId, sourceId, content: "Lore" })
			.returning();
		return chunk?.id as string;
	}

	async function createCorrection(
		supersededChunkIds: string[],
		createdChunkIds: string[],
	) {
		const [row] = await db
			.insert(chunkCorrections)
			.values({
				campaignId,
				correctionText: "The duke is alive.",
				supersededChunkIds,
				createdChunkIds,
			})
			.returning();
		return row?.id as string;
	}

	async function createEntity(sourceId: string) {
		return entityService.create(db, {
			campaignId,
			name: "Duke Aldric",
			type: "npc",
			description: "Rules the vale.",
			sourceId,
			attributes: { extractedFrom: sourceId },
		});
	}

	async function createToken(sourceId: string) {
		const { token } = await writeRequestService.createPreview(db, {
			campaignId,
			toolName: "ingest_entities",
			payload: { campaignId, sourceId, candidates: [] },
		});
		return token;
	}

	async function snapshot() {
		const byCampaign = eq(chunks.campaignId, campaignId);
		return {
			sources: await sourceService.listByCampaign(db, campaignId),
			chunks: await db.select().from(chunks).where(byCampaign),
			entities: await db
				.select()
				.from(entities)
				.where(eq(entities.campaignId, campaignId)),
			corrections: await db
				.select()
				.from(chunkCorrections)
				.where(eq(chunkCorrections.campaignId, campaignId)),
			tokens: await db
				.select()
				.from(writeRequests)
				.where(eq(writeRequests.campaignId, campaignId)),
		};
	}

	/** `db`, except that deleting the source row itself throws. */
	function failingOnSourceDelete(target: Database | Transaction): Database {
		return new Proxy(target, {
			get(obj, prop) {
				if (prop === "transaction") {
					return (fn: (tx: Transaction) => Promise<unknown>) =>
						obj.transaction((tx) =>
							fn(failingOnSourceDelete(tx) as unknown as Transaction),
						);
				}
				if (prop === "delete") {
					return (table: Parameters<Database["delete"]>[0]) => {
						if (table === sources) throw new Error("forced failure");
						return obj.delete(table);
					};
				}
				const value = Reflect.get(obj, prop);
				return typeof value === "function" ? value.bind(obj) : value;
			},
		}) as Database;
	}

	describe("delete", () => {
		it("removes the source and its chunks, leaving an attached entity unchanged but unlinked", async () => {
			const source = await createSource();
			const chunkId = await createChunk(source.id);
			const entity = await createEntity(source.id);

			const result = await sourceService.delete(db, {
				campaignId,
				id: source.id,
			});

			expect(result).toEqual({
				id: source.id,
				name: "primer.md",
				storageKey: null,
				chunkCount: 1,
				unlinkedEntityIds: [entity.id],
				removedCorrectionIds: [],
			});
			const after = await snapshot();
			expect(after.sources).toEqual([]);
			expect(after.chunks.map((c) => c.id)).not.toContain(chunkId);
			expect(after.entities).toEqual([{ ...entity, sourceId: null }]);
		});

		it("removes a correction attached to the source and keeps one whose replacement lives elsewhere", async () => {
			const source = await createSource();
			const original = await createChunk(source.id);
			const replacementInside = await createChunk(source.id);
			const replacementOutside = await createChunk(null);
			const attached = await createCorrection([original], [replacementInside]);
			const elsewhere = await createCorrection(
				[original],
				[replacementOutside],
			);

			const result = await sourceService.delete(db, {
				campaignId,
				id: source.id,
			});

			expect(result.removedCorrectionIds).toEqual([attached]);
			const after = await snapshot();
			expect(after.corrections.map((c) => c.id)).toEqual([elsewhere]);
			expect(after.chunks.map((c) => c.id)).toEqual([replacementOutside]);
		});

		it("expires the source's pending write requests and no others", async () => {
			const source = await createSource();
			const other = await createSource();
			const stale = await createToken(source.id);
			const kept = await createToken(other.id);

			await sourceService.delete(db, { campaignId, id: source.id });

			await expect(writeRequestService.getPending(db, stale)).rejects.toThrow(
				NotFoundError,
			);
			await expect(
				writeRequestService.getPending(db, kept),
			).resolves.toMatchObject({ sourceId: other.id });
		});

		it("leaves everything in place when it fails partway", async () => {
			const source = await createSource();
			const chunkId = await createChunk(source.id);
			await createEntity(source.id);
			await createCorrection([], [chunkId]);
			await createToken(source.id);
			const before = await snapshot();

			await expect(
				sourceService.delete(failingOnSourceDelete(db), {
					campaignId,
					id: source.id,
				}),
			).rejects.toThrow("forced failure");

			expect(await snapshot()).toEqual(before);
		});

		it("refuses a correction the caller did not expect, deleting nothing", async () => {
			const source = await createSource();
			const chunkId = await createChunk(source.id);
			await createCorrection([], [chunkId]);
			const before = await snapshot();

			await expect(
				sourceService.delete(db, {
					campaignId,
					id: source.id,
					expectedCorrectionIds: [],
				}),
			).rejects.toThrow(ValidationError);

			expect(await snapshot()).toEqual(before);
		});

		it.each(["extracting", "chunking", "embedding"])(
			"refuses a source in %s updated just now",
			async (status) => {
				const source = await createSource();
				await db
					.update(sources)
					.set({ status })
					.where(eq(sources.id, source.id));

				await expect(
					sourceService.delete(db, { campaignId, id: source.id }),
				).rejects.toThrow(ValidationError);
				await expect(
					sourceService.previewDelete(db, { campaignId, id: source.id }),
				).rejects.toThrow(ValidationError);
				await sourceService.getByIdUnscoped(db, source.id);
			},
		);

		it("deletes a source stuck in embedding for two hours", async () => {
			const source = await createSource();
			await db
				.update(sources)
				.set({
					status: "embedding",
					updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
				})
				.where(eq(sources.id, source.id));

			await sourceService.delete(db, { campaignId, id: source.id });

			await expect(
				sourceService.getByIdUnscoped(db, source.id),
			).rejects.toThrow(NotFoundError);
		});

		it("throws NotFoundError for another campaign's source", async () => {
			const other = await createCampaign("Other Campaign");
			const theirs = await createSource(other.id);

			await expect(
				sourceService.delete(db, { campaignId, id: theirs.id }),
			).rejects.toThrow(NotFoundError);
			await expect(
				sourceService.previewDelete(db, { campaignId, id: theirs.id }),
			).rejects.toThrow(NotFoundError);
			await sourceService.getByIdUnscoped(db, theirs.id);
		});
	});

	describe("previewDelete", () => {
		it("reports the chunks, entities and corrections without changing anything", async () => {
			const source = await createSource();
			const chunkId = await createChunk(source.id);
			const entity = await createEntity(source.id);
			const correctionId = await createCorrection([], [chunkId]);
			const before = await snapshot();

			const preview = await sourceService.previewDelete(db, {
				campaignId,
				id: source.id,
			});

			expect(preview).toEqual({
				source: {
					id: source.id,
					name: "primer.md",
					type: "markdown",
					status: "pending",
					createdAt: source.createdAt,
				},
				chunkCount: 1,
				entities: [{ id: entity.id, name: "Duke Aldric", type: "npc" }],
				corrections: [
					{
						id: correctionId,
						correctionText: "The duke is alive.",
						createdAt: expect.any(Date),
					},
				],
			});
			expect(await snapshot()).toEqual(before);
		});
	});

	describe("deleteUnscoped", () => {
		it("removes the source record", async () => {
			const source = await createSource();

			await sourceService.deleteUnscoped(db, source.id);

			await expect(
				sourceService.getByIdUnscoped(db, source.id),
			).rejects.toThrow(NotFoundError);
		});

		it("does not throw when deleting a non-existent source (idempotent)", async () => {
			const fakeId = "00000000-0000-0000-0000-000000000000";
			await expect(
				sourceService.deleteUnscoped(db, fakeId),
			).resolves.toBeUndefined();
		});
	});

	describe("replace", () => {
		it("deletes the old source and creates a new one", async () => {
			const old = await sourceService.create(db, {
				campaignId,
				name: "original.pdf",
				type: "pdf",
				sizeBytes: 1000,
				hash: "old-hash",
			});

			const replacement = await sourceService.replace(db, old.id, {
				campaignId,
				name: "original.pdf",
				type: "pdf",
				sizeBytes: 2000,
				hash: "new-hash",
			});

			// Old source should be gone
			await expect(sourceService.getByIdUnscoped(db, old.id)).rejects.toThrow(
				NotFoundError,
			);
			// New source should exist with new hash
			expect(replacement.hash).toBe("new-hash");
			expect(replacement.sizeBytes).toBe(2000);
		});

		it("keeps the old source when the new one cannot be created", async () => {
			const old = await createSource();
			await createChunk(old.id);
			const before = await snapshot();

			await expect(
				sourceService.replace(db, old.id, {
					campaignId: "00000000-0000-0000-0000-000000000000",
					name: "primer.md",
					type: "markdown",
					sizeBytes: 10,
					hash: null,
				}),
			).rejects.toThrow();

			expect(await snapshot()).toEqual(before);
		});
	});

	describe("listNonSupersededChunkIdsForSource", () => {
		it("returns active chunk ids for the source and excludes superseded ones", async () => {
			const source = await sourceService.create(db, {
				campaignId,
				name: "canon.md",
				type: "paste",
				sizeBytes: null,
				hash: null,
			});

			const [activeA, superseded, activeB] = await db
				.insert(chunks)
				.values([
					{
						campaignId,
						sourceId: source.id,
						content: "Active A",
						status: "active",
					},
					{
						campaignId,
						sourceId: source.id,
						content: "Superseded",
						status: "superseded",
					},
					{
						campaignId,
						sourceId: source.id,
						content: "Active B",
						status: "active",
					},
				])
				.returning();

			const ids = await sourceService.listNonSupersededChunkIdsForSource(
				db,
				campaignId,
				source.id,
			);

			expect(ids).toEqual(expect.arrayContaining([activeA?.id, activeB?.id]));
			expect(ids).not.toContain(superseded?.id);
			expect(ids).toHaveLength(2);
		});

		it("throws NotFoundError when the source belongs to another campaign", async () => {
			const other = await createCampaign("Other");
			const source = await sourceService.create(db, {
				campaignId: other.id,
				name: "theirs.md",
				type: "paste",
				sizeBytes: null,
				hash: null,
			});

			await expect(
				sourceService.listNonSupersededChunkIdsForSource(
					db,
					campaignId,
					source.id,
				),
			).rejects.toThrow(NotFoundError);
		});
	});
});
