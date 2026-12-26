import { statBlockTemplates } from "@questlog/core/db/schema/index.js";
import {
	basisVector,
	deleteCampaignTree,
} from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const HTML = "<h1>{{name}}</h1>";

describe("stat block template tools", () => {
	let client: Awaited<ReturnType<typeof connectedClient>>;
	let campaignId: string;
	let template: { id: string; name: string };

	beforeEach(async () => {
		client = await connectedClient(createMockFetch(basisVector(0)));
		campaignId = (
			await campaignService.create(db, {
				name: "Ashfall Primer Campaign",
				theme: "fantasy",
			})
		).id;
		const created = await client.callTool({
			name: "create_stat_block_template",
			arguments: { name: "Classic", html: HTML },
		});
		expect(created.isError).toBeFalsy();
		template = parse(created);
	});

	// The campaign may reference the template, so it goes first.
	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
		await db
			.delete(statBlockTemplates)
			.where(eq(statBlockTemplates.id, template.id));
	});

	it("creates and lists templates without returning html", async () => {
		expect(template.name).toBe("Classic");
		expect(template).not.toHaveProperty("html");

		const listed = parse(
			await client.callTool({ name: "list_stat_block_templates" }),
		);
		const mine = listed.find((t: { id: string }) => t.id === template.id);
		expect(Object.keys(mine).sort()).toEqual([
			"createdAt",
			"id",
			"name",
			"updatedAt",
		]);
	});

	it("sets and clears a campaign's template", async () => {
		const set = await client.callTool({
			name: "set_campaign_stat_block_template",
			arguments: { campaignId, templateId: template.id },
		});
		expect(parse(set).statBlockTemplateId).toBe(template.id);

		const cleared = await client.callTool({
			name: "set_campaign_stat_block_template",
			arguments: { campaignId, templateId: null },
		});
		expect(parse(cleared).statBlockTemplateId).toBeNull();
	});

	it("returns NOT_FOUND for an unknown template or campaign", async () => {
		for (const args of [
			{ campaignId, templateId: UNKNOWN_ID },
			{ campaignId: UNKNOWN_ID, templateId: template.id },
		]) {
			const result = await client.callTool({
				name: "set_campaign_stat_block_template",
				arguments: args,
			});
			expect(result.isError).toBe(true);
			expect(parse(result).error.code).toBe("NOT_FOUND");
		}
	});
});
