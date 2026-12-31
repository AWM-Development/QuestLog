import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { entities, sessionEntities, sessions } from "../db/schema/index.js";
import { createTestDb, deleteCampaignTree } from "../db/test-helpers.js";
import { NotFoundError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { entityDetailService } from "./entity-detail.service.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("entityDetailService", () => {
	let campaignId: string;

	async function addEntity(
		name: string,
		values: Partial<typeof entities.$inferInsert> = {},
	) {
		const [row] = await db
			.insert(entities)
			.values({ campaignId, name, type: "npc", ...values })
			.returning();
		return row as typeof entities.$inferSelect;
	}

	async function addSession(sessionNumber: number, date: string) {
		const [row] = await db
			.insert(sessions)
			.values({
				campaignId,
				sessionNumber,
				date: new Date(date),
				title: `Session ${sessionNumber}`,
				content: "notes",
			})
			.returning();
		return row as typeof sessions.$inferSelect;
	}

	async function link(
		sessionId: string,
		entityId: string,
		matchType = "confirmed",
	) {
		await db.insert(sessionEntities).values({ sessionId, entityId, matchType });
	}

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	describe("findByName", () => {
		it("answers ambiguous with both candidates for a tie across parents", async () => {
			const north = await addEntity("Northgate", { type: "location" });
			const south = await addEntity("Southgate", { type: "location" });
			const a = await addEntity("Gatekeeper", { parentEntityId: north.id });
			const b = await addEntity("Gatekeeper", { parentEntityId: south.id });

			const result = await entityDetailService.findByName(db, {
				campaignId,
				name: "Gatekeeper",
			});

			expect(result.status).toBe("ambiguous");
			if (result.status !== "ambiguous") return;
			expect(result.candidates.map((c) => c.id).sort()).toEqual(
				[a.id, b.id].sort(),
			);
		});

		it("lets any other error through", async () => {
			await expect(
				entityDetailService.findByName(db, { campaignId, name: "Nobody" }),
			).rejects.toThrow(NotFoundError);
		});
	});

	describe("listSessions", () => {
		it("returns confirmed sessions newest first, without content", async () => {
			const npc = await addEntity("Madam Eva");
			const first = await addSession(1, "2026-01-01");
			const secondEarly = await addSession(2, "2026-01-08");
			const secondLate = await addSession(2, "2026-01-09");
			for (const s of [secondEarly, first, secondLate]) {
				await link(s.id, npc.id);
			}

			const result = await entityDetailService.listSessions(db, {
				campaignId,
				entityId: npc.id,
			});

			expect(result.map((s) => s.id)).toEqual([
				secondLate.id,
				secondEarly.id,
				first.id,
			]);
			expect(result[0]).toEqual({
				id: secondLate.id,
				sessionNumber: 2,
				title: "Session 2",
				date: secondLate.date,
				summary: null,
				status: "draft",
			});
		});

		it("gives one row for a session linked twice and none for an ambiguous link", async () => {
			const npc = await addEntity("Madam Eva");
			const twice = await addSession(1, "2026-01-01");
			const unsure = await addSession(2, "2026-01-08");
			await link(twice.id, npc.id);
			await link(twice.id, npc.id);
			await link(unsure.id, npc.id, "ambiguous");

			const result = await entityDetailService.listSessions(db, {
				campaignId,
				entityId: npc.id,
			});

			expect(result.map((s) => s.id)).toEqual([twice.id]);
		});

		it("refuses an entity from another campaign", async () => {
			const other = await campaignService.create(db, {
				name: "Elsewhere",
				theme: "fantasy",
			});
			const npc = await addEntity("Madam Eva");

			await expect(
				entityDetailService.listSessions(db, {
					campaignId: other.id,
					entityId: npc.id,
				}),
			).rejects.toThrow(NotFoundError);
			await deleteCampaignTree(db, other.id);
		});
	});
});
