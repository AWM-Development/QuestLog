import { inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { statBlockTemplates } from "../db/schema/index.js";
import { createTestDb, deleteCampaignTree } from "../db/test-helpers.js";
import { NotFoundError } from "../lib/errors.js";
import { campaignService } from "./campaign.service.js";
import { statBlockTemplateService } from "./stat-block-template.service.js";

const { db, close } = createTestDb();
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

afterAll(async () => {
	await close();
});

describe("statBlockTemplateService", () => {
	let campaignId: string;
	let templateIds: string[];

	beforeEach(async () => {
		templateIds = [];
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		// The campaign references a template, so it goes first.
		await deleteCampaignTree(db, campaignId);
		if (templateIds.length > 0) {
			await db
				.delete(statBlockTemplates)
				.where(inArray(statBlockTemplates.id, templateIds));
		}
	});

	async function createTemplate(name: string) {
		const template = await statBlockTemplateService.create(db, {
			name,
			html: "<h1>{{name}}</h1>",
		});
		templateIds.push(template.id);
		return template;
	}

	it("create + list round-trips, newest first", async () => {
		const older = await createTemplate("Classic");
		const newer = await createTemplate("Compact");

		const listed = (await statBlockTemplateService.list(db)).filter((t) =>
			templateIds.includes(t.id),
		);

		expect(listed).toEqual([newer, older]);
		expect(older.html).toBe("<h1>{{name}}</h1>");
	});

	it("getById returns the template, and NotFoundError when missing", async () => {
		const template = await createTemplate("Classic");

		await expect(
			statBlockTemplateService.getById(db, template.id),
		).resolves.toEqual(template);
		await expect(
			statBlockTemplateService.getById(db, UNKNOWN_ID),
		).rejects.toThrow(NotFoundError);
	});

	describe("campaignService.setStatBlockTemplate", () => {
		it("persists the choice on the campaign, and null clears it", async () => {
			const template = await createTemplate("Classic");

			await campaignService.setStatBlockTemplate(db, campaignId, template.id);
			await expect(
				campaignService.getById(db, campaignId),
			).resolves.toMatchObject({ statBlockTemplateId: template.id });

			await campaignService.setStatBlockTemplate(db, campaignId, null);
			await expect(
				campaignService.getById(db, campaignId),
			).resolves.toMatchObject({ statBlockTemplateId: null });
		});

		it("rejects an unknown template and keeps the current choice", async () => {
			const template = await createTemplate("Classic");
			await campaignService.setStatBlockTemplate(db, campaignId, template.id);

			await expect(
				campaignService.setStatBlockTemplate(db, campaignId, UNKNOWN_ID),
			).rejects.toThrow(NotFoundError);
			await expect(
				campaignService.getById(db, campaignId),
			).resolves.toMatchObject({ statBlockTemplateId: template.id });
		});

		it("rejects an unknown campaign", async () => {
			await expect(
				campaignService.setStatBlockTemplate(db, UNKNOWN_ID, null),
			).rejects.toThrow(NotFoundError);
		});
	});
});
