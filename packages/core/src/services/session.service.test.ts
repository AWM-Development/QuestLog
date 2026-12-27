import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "../db/test-helpers.js";
import { NotFoundError, ValidationError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { entityService } from "./entity.service.js";
import { sessionService } from "./session.service.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("sessionService", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const c = await campaignService.create(db, {
			name: "Test Campaign",
			theme: "fantasy",
		});
		campaignId = c.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	describe("create", () => {
		it("creates a session with sessionNumber 1 and status draft", async () => {
			const s = await sessionService.create(db, { campaignId });

			expect(s.sessionNumber).toBe(1);
			expect(s.status).toBe("draft");
			expect(s.content).toBe("");
			expect(s.campaignId).toBe(campaignId);
			expect(s.date).toBeInstanceOf(Date);
		});

		it("increments sessionNumber per campaign", async () => {
			const a = await sessionService.create(db, { campaignId });
			const b = await sessionService.create(db, { campaignId });
			expect(a.sessionNumber).toBe(1);
			expect(b.sessionNumber).toBe(2);
		});

		it("accepts optional title and content", async () => {
			const s = await sessionService.create(db, {
				campaignId,
				title: "Session A",
				content: '{"type":"doc","content":[]}',
			});
			expect(s.title).toBe("Session A");
			expect(s.content).toBe('{"type":"doc","content":[]}');
		});

		it("throws NotFoundError for unknown campaign", async () => {
			await expect(
				sessionService.create(db, {
					campaignId: "00000000-0000-0000-0000-000000000000",
				}),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("getByIdUnscoped", () => {
		it("returns a session when it exists", async () => {
			const created = await sessionService.create(db, { campaignId });
			const found = await sessionService.getByIdUnscoped(db, created.id);
			expect(found.id).toBe(created.id);
		});

		it("throws NotFoundError for missing id", async () => {
			await expect(
				sessionService.getByIdUnscoped(
					db,
					"00000000-0000-0000-0000-000000000000",
				),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("getByIdForCampaign", () => {
		it("returns a session when it belongs to the given campaign", async () => {
			const created = await sessionService.create(db, { campaignId });
			const found = await sessionService.getByIdForCampaign(
				db,
				campaignId,
				created.id,
			);
			expect(found.id).toBe(created.id);
		});

		it("throws NotFoundError for a session owned by a different campaign", async () => {
			const otherCampaign = await campaignService.create(db, {
				name: "Other Campaign",
				theme: "sci-fi",
			});
			const created = await sessionService.create(db, {
				campaignId: otherCampaign.id,
			});

			await expect(
				sessionService.getByIdForCampaign(db, campaignId, created.id),
			).rejects.toThrow(NotFoundError);
		});

		it("throws NotFoundError for non-existent id", async () => {
			await expect(
				sessionService.getByIdForCampaign(
					db,
					campaignId,
					"00000000-0000-0000-0000-000000000000",
				),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("list", () => {
		it("returns sessions ordered by sessionNumber descending", async () => {
			await sessionService.create(db, { campaignId, title: "One" });
			await sessionService.create(db, { campaignId, title: "Two" });

			const rows = await sessionService.list(db, campaignId);
			expect(rows).toHaveLength(2);
			expect(rows[0]?.sessionNumber).toBe(2);
			expect(rows[1]?.sessionNumber).toBe(1);
		});

		it("returns empty array when campaign has no sessions", async () => {
			const rows = await sessionService.list(db, campaignId);
			expect(rows).toEqual([]);
		});
	});

	describe("update", () => {
		it("updates provided fields", async () => {
			const created = await sessionService.create(db, { campaignId });
			const updated = await sessionService.update(db, {
				id: created.id,
				title: "Updated",
				content: '{"type":"doc","content":[]}',
			});
			expect(updated.title).toBe("Updated");
			expect(updated.content).toBe('{"type":"doc","content":[]}');
		});

		it("throws NotFoundError for missing session", async () => {
			await expect(
				sessionService.update(db, {
					id: "00000000-0000-0000-0000-000000000000",
					title: "Nope",
				}),
			).rejects.toThrow(NotFoundError);
		});

		const writer = "11111111-1111-4111-8111-111111111111";
		const otherWriter = "22222222-2222-4222-8222-222222222222";

		async function savedAtTwo() {
			const { id } = await sessionService.create(db, { campaignId });
			await sessionService.update(db, {
				id,
				content: "newer",
				contentVersion: { writer, number: 2 },
			});
			return id;
		}

		it("refuses a save sent earlier but applied later", async () => {
			const id = await savedAtTwo();

			await expect(
				sessionService.update(db, {
					id,
					content: "older",
					contentVersion: { writer, number: 1 },
				}),
			).rejects.toThrow(ValidationError);
			const stored = await sessionService.getByIdUnscoped(db, id);
			expect(stored.content).toBe("newer");
			expect(stored.contentVersion).toBe(2);
		});

		it("accepts the same number again", async () => {
			const id = await savedAtTwo();

			const row = await sessionService.update(db, {
				id,
				content: "again",
				contentVersion: { writer, number: 2 },
			});

			expect(row.content).toBe("again");
		});

		it("accepts a lower number from another writer", async () => {
			const id = await savedAtTwo();

			const row = await sessionService.update(db, {
				id,
				content: "elsewhere",
				contentVersion: { writer: otherWriter, number: 1 },
			});

			expect(row.content).toBe("elsewhere");
			expect(row.contentWriter).toBe(otherWriter);
			expect(row.contentVersion).toBe(1);
		});

		it("saves without a version and keeps the stored one", async () => {
			const id = await savedAtTwo();

			const row = await sessionService.update(db, { id, content: "plain" });

			expect(row.content).toBe("plain");
			expect(row.contentWriter).toBe(writer);
			expect(row.contentVersion).toBe(2);
		});

		it("throws NotFoundError for a versioned save of a missing session", async () => {
			await expect(
				sessionService.update(db, {
					id: "00000000-0000-0000-0000-000000000000",
					content: "text",
					contentVersion: { writer, number: 1 },
				}),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("finalize", () => {
		it("sets status to finalized and applies metadata", async () => {
			const created = await sessionService.create(db, { campaignId });
			const done = await sessionService.finalize(db, {
				id: created.id,
				title: "Finale",
				summary: "Done",
				tags: ["a", "b"],
			});
			expect(done.status).toBe("finalized");
			expect(done.title).toBe("Finale");
			expect(done.summary).toBe("Done");
			expect(done.tags).toEqual(["a", "b"]);
		});

		it("throws NotFoundError for missing session", async () => {
			await expect(
				sessionService.finalize(db, {
					id: "00000000-0000-0000-0000-000000000000",
				}),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("linkEntities", () => {
		it("inserts one session_entities row per span", async () => {
			const session = await sessionService.create(db, { campaignId });
			const entityA = await entityService.create(db, {
				campaignId,
				name: "Mira Duskwood",
				type: "npc",
			});
			const entityB = await entityService.create(db, {
				campaignId,
				name: "Ashfall Peak",
				type: "location",
			});

			const linked = await sessionService.linkEntities(db, session.id, [
				{
					entityId: entityA.id,
					entityName: "Mira Duskwood",
					entityType: "npc",
					startIndex: 0,
					endIndex: 13,
					matchType: "confirmed",
					candidates: [],
				},
				{
					entityId: entityB.id,
					entityName: "Ashfall Peak",
					entityType: "location",
					startIndex: 20,
					endIndex: 32,
					matchType: "ambiguous",
					candidates: [],
				},
			]);

			expect(linked).toHaveLength(2);
			expect(linked[0]?.entityId).toBe(entityA.id);
			expect(linked[0]?.matchType).toBe("confirmed");
			expect(linked[1]?.entityId).toBe(entityB.id);
			expect(linked[1]?.matchType).toBe("ambiguous");

			const rows = await db.execute(sql`
        SELECT session_id, entity_id, match_type FROM session_entities
        WHERE session_id = ${session.id}
      `);
			expect(rows).toHaveLength(2);
		});

		it("inserts nothing and returns an empty array for zero spans", async () => {
			const session = await sessionService.create(db, { campaignId });

			const linked = await sessionService.linkEntities(db, session.id, []);

			expect(linked).toEqual([]);
			const rows = await db.execute(sql`
        SELECT id FROM session_entities WHERE session_id = ${session.id}
      `);
			expect(rows).toHaveLength(0);
		});

		it("dedupes repeated mentions of the same entity into one row", async () => {
			const session = await sessionService.create(db, { campaignId });
			const entity = await entityService.create(db, {
				campaignId,
				name: "Mira Duskwood",
				type: "npc",
			});

			const linked = await sessionService.linkEntities(db, session.id, [
				{
					entityId: entity.id,
					entityName: "Mira Duskwood",
					entityType: "npc",
					startIndex: 0,
					endIndex: 13,
					matchType: "confirmed",
					candidates: [],
				},
				{
					entityId: entity.id,
					entityName: "Mira Duskwood",
					entityType: "npc",
					startIndex: 40,
					endIndex: 53,
					matchType: "confirmed",
					candidates: [],
				},
			]);

			expect(linked).toHaveLength(1);
			expect(linked[0]?.entityId).toBe(entity.id);

			const rows = await db.execute(sql`
        SELECT session_id, entity_id, match_type FROM session_entities
        WHERE session_id = ${session.id}
      `);
			expect(rows).toHaveLength(1);
		});
	});
});
