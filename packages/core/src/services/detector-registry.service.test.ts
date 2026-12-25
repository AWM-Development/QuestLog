import { sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { createTestDb } from "../db/test-helpers.js";
import { NotFoundError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { detectorRegistry } from "./detector-registry.service.js";
import { entityService } from "./entity.service.js";

const { db, close } = createTestDb();

afterAll(async () => {
	await close();
});

describe("detectorRegistry", () => {
	it("invokes a registered detector with db and the input and returns its result", async () => {
		const input = { campaignId: "campaign", text: "some text" };
		const spans = [
			{
				entityId: "id",
				entityName: "Strahd",
				entityType: "npc",
				startIndex: 0,
				endIndex: 6,
				matchType: "confirmed" as const,
				candidates: [],
			},
		];
		const detector = vi.fn().mockResolvedValue(spans);
		detectorRegistry.register("x", detector);

		const result = await detectorRegistry.detect(db, "x", input);

		expect(detector).toHaveBeenCalledWith(db, input);
		expect(result).toBe(spans);
	});

	it("rejects with NotFoundError for an unregistered type", async () => {
		await expect(
			detectorRegistry.detect(db, "unregistered-key", {
				campaignId: "campaign",
				text: "some text",
			}),
		).rejects.toThrow(NotFoundError);
	});

	describe('the "entity" detector', () => {
		beforeEach(async () => {
			await db.execute(sql`BEGIN`);
		});

		afterEach(async () => {
			await db.execute(sql`ROLLBACK`);
		});

		it("is registered on import and returns the same spans as entityService.detectSpans", async () => {
			const campaign = await campaignService.create(db, {
				name: "Test Campaign",
				theme: "fantasy",
			});
			await entityService.create(db, {
				campaignId: campaign.id,
				name: "Strahd",
				type: "npc",
			});
			const input = {
				campaignId: campaign.id,
				text: "Strahd appeared at the gate",
			};

			const spans = await detectorRegistry.detect(db, "entity", input);

			expect(spans).toHaveLength(1);
			expect(spans).toEqual(await entityService.detectSpans(db, input));
		});
	});
});
