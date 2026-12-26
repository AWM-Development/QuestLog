import { entities, writeRequests } from "@questlog/core/db/schema/index.js";
import {
	basisVector,
	deleteCampaignTree,
} from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

describe("update_entity + confirm_update_entity tools", () => {
	// confirm_update_entity opens its own db.transaction() (via
	// writeRequestService.confirm), which does not compose with a raw
	// BEGIN/ROLLBACK wrapper on the same connection (.claude/rules/backend.md
	// "Test DB pattern") — use explicit FK-safe cleanup instead.
	let campaignId: string;

	beforeEach(async () => {
		vi.clearAllMocks();

		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	it("previews the proposed changes without persisting anything", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			description: "A road warden.",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "update_entity",
			arguments: {
				campaignId,
				entityId: entity.id,
				name: "Mira Duskwood-Voss",
			},
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");

		expect(payload.token).toBeDefined();
		expect(payload.preview.before).toMatchObject({
			name: "Mira Duskwood",
			description: "A road warden.",
		});
		expect(payload.preview.after).toMatchObject({
			name: "Mira Duskwood-Voss",
			description: "A road warden.",
		});

		const [unchanged] = await db
			.select()
			.from(entities)
			.where(eq(entities.id, entity.id));
		expect(unchanged?.name).toBe("Mira Duskwood");
	});

	it("persists only the provided fields on confirm, leaving the rest unchanged", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			description: "A road warden.",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const previewResult = await client.callTool({
			name: "update_entity",
			arguments: {
				campaignId,
				entityId: entity.id,
				description: "A road warden turned mercenary.",
			},
		});
		const previewContent = previewResult.content as Array<{
			type: string;
			text: string;
		}>;
		const { token } = JSON.parse(previewContent[0]?.text ?? "{}");

		const confirmResult = await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});

		expect(confirmResult.isError).toBeFalsy();
		const confirmContent = confirmResult.content as Array<{
			type: string;
			text: string;
		}>;
		const confirmed = JSON.parse(confirmContent[0]?.text ?? "{}");
		expect(confirmed.description).toBe("A road warden turned mercenary.");
		expect(confirmed.name).toBe("Mira Duskwood");
		expect(confirmed.type).toBe("npc");

		const [updated] = await db
			.select()
			.from(entities)
			.where(eq(entities.id, entity.id));
		expect(updated?.name).toBe("Mira Duskwood");
		expect(updated?.description).toBe("A road warden turned mercenary.");
	});

	it("previews dmNotes in both before and after, and confirm persists it (T-161)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
			dmNotes: "Secretly reports to Baron Voss.",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const previewResult = await client.callTool({
			name: "update_entity",
			arguments: {
				campaignId,
				entityId: entity.id,
				dmNotes: "Secretly reports to Baron Voss, now defected.",
			},
		});

		expect(previewResult.isError).toBeFalsy();
		const previewContent = previewResult.content as Array<{
			type: string;
			text: string;
		}>;
		const { token, preview } = JSON.parse(previewContent[0]?.text ?? "{}");
		expect(preview.before.dmNotes).toBe("Secretly reports to Baron Voss.");
		expect(preview.after.dmNotes).toBe(
			"Secretly reports to Baron Voss, now defected.",
		);

		const confirmResult = await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});
		expect(confirmResult.isError).toBeFalsy();
		const confirmContent = confirmResult.content as Array<{
			type: string;
			text: string;
		}>;
		const confirmed = JSON.parse(confirmContent[0]?.text ?? "{}");
		expect(confirmed.dmNotes).toBe(
			"Secretly reports to Baron Voss, now defected.",
		);
	});

	it("previews and confirms a change to two stat-block fields only (T-175)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Ash Wolf",
			type: "monster",
			armorClass: 13,
			hitPoints: 11,
			challengeRating: 0.25,
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const previewResult = await client.callTool({
			name: "update_entity",
			arguments: {
				campaignId,
				entityId: entity.id,
				hitPoints: 22,
				speed: { walk: 40 },
			},
		});

		expect(previewResult.isError).toBeFalsy();
		const previewContent = previewResult.content as Array<{
			type: string;
			text: string;
		}>;
		const { token, preview } = JSON.parse(previewContent[0]?.text ?? "{}");
		const unchanged = {
			name: "Ash Wolf",
			type: "monster",
			description: null,
			dmNotes: null,
			linkedEntityId: null,
			parentEntityId: null,
		};
		expect(preview.before).toEqual({
			...unchanged,
			hitPoints: 11,
			speed: null,
		});
		expect(preview.after).toEqual({
			...unchanged,
			hitPoints: 22,
			speed: { walk: 40 },
		});

		const confirmResult = await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});
		expect(confirmResult.isError).toBeFalsy();

		expect(
			await entityService.getById(db, campaignId, entity.id),
		).toMatchObject({
			hitPoints: 22,
			speed: { walk: 40 },
			armorClass: 13,
			challengeRating: 0.25,
		});
	});

	it("rejects an invalid type before it reaches the service", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "update_entity",
			arguments: { campaignId, entityId: entity.id, type: "wizard" },
		});

		expect(result.isError).toBe(true);

		const [unchanged] = await db
			.select()
			.from(entities)
			.where(eq(entities.id, entity.id));
		expect(unchanged?.type).toBe("npc");
	});

	it("rejects a preview with no fields to update before it reaches the service", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "update_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBe(true);
		expect(parse(result).error.code).toBe("VALIDATION_ERROR");
		expect(parse(result).error.message).toMatch(/^At least one of name/);
		const requests = await db
			.select()
			.from(writeRequests)
			.where(eq(writeRequests.campaignId, campaignId));
		expect(requests).toEqual([]);

		const [unchanged] = await db
			.select()
			.from(entities)
			.where(eq(entities.id, entity.id));
		expect(unchanged?.name).toBe("Mira Duskwood");
	});

	it("rejects a preview for a bogus entityId before a write request is even created", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const unknownEntityId = "00000000-0000-0000-0000-000000000000";

		const result = await client.callTool({
			name: "update_entity",
			arguments: { campaignId, entityId: unknownEntityId, name: "Ghost" },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.error.code).toBe("NOT_FOUND");
	});

	it("returns a well-formed not-found error from confirm_update_entity for a bogus entityId", async () => {
		// Bypasses update_entity's own fail-fast getById check (see the test
		// above) to exercise entityService.update's independent not-found guard
		// inside the confirm transaction — the defense-in-depth path a stale or
		// hand-crafted token would hit.
		const unknownEntityId = "00000000-0000-0000-0000-000000000000";
		const { token } = await writeRequestService.createPreview(db, {
			campaignId,
			toolName: "update_entity",
			payload: {
				campaignId,
				entityId: unknownEntityId,
				fields: { name: "Ghost" },
			},
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.error.code).toBe("NOT_FOUND");
	});

	it("returns a well-formed not-found error on a second confirm with the same token and does not double-apply", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const previewResult = await client.callTool({
			name: "update_entity",
			arguments: { campaignId, entityId: entity.id, name: "Mira Voss" },
		});
		const previewContent = previewResult.content as Array<{
			type: string;
			text: string;
		}>;
		const { token } = JSON.parse(previewContent[0]?.text ?? "{}");

		await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});
		const secondResult = await client.callTool({
			name: "confirm_update_entity",
			arguments: { token },
		});

		expect(secondResult.isError).toBe(true);
		const secondContent = secondResult.content as Array<{
			type: string;
			text: string;
		}>;
		const secondPayload = JSON.parse(secondContent[0]?.text ?? "{}");
		expect(secondPayload.error.code).toBe("NOT_FOUND");

		const [updated] = await db
			.select()
			.from(entities)
			.where(eq(entities.id, entity.id));
		expect(updated?.name).toBe("Mira Voss");
	});

	describe("parentEntityId (T-189)", () => {
		const place = (name: string, parentEntityId?: string) =>
			entityService.create(db, {
				campaignId,
				name,
				type: "location",
				parentEntityId,
			});

		type Client = Awaited<ReturnType<typeof connectedClient>>;
		const call = async (
			client: Client,
			name: string,
			args: Record<string, unknown>,
		) => {
			const result = await client.callTool({ name, arguments: args });
			return { isError: result.isError, body: parse(result) };
		};

		const previewCount = async () =>
			(
				await db
					.select()
					.from(writeRequests)
					.where(eq(writeRequests.campaignId, campaignId))
			).length;

		it("previews, then confirms, moving an entity under a parent and detaching it", async () => {
			const keep = await place("Ash Keep");
			const hall = await place("Entrance Hall");
			const client = await connectedClient(createMockFetch(basisVector(0)));

			for (const [from, to] of [
				[null, keep.id],
				[keep.id, null],
			]) {
				const { body } = await call(client, "update_entity", {
					campaignId,
					entityId: hall.id,
					parentEntityId: to,
				});
				expect(body.preview.before.parentEntityId).toBe(from);
				expect(body.preview.after.parentEntityId).toBe(to);

				const confirmed = await call(client, "confirm_update_entity", {
					token: body.token,
				});
				expect(confirmed.isError).toBeFalsy();

				const fetched = await call(client, "get_entity", {
					campaignId,
					entityId: hall.id,
				});
				expect(fetched.body.parentEntityId).toBe(to);

				const listed = await call(client, "list_entities", {
					campaignId,
					parentEntityId: keep.id,
				});
				expect(listed.isError).toBeFalsy();
				expect(JSON.stringify(listed.body).includes(hall.id)).toBe(
					to === keep.id,
				);
			}
		});

		it("rejects a self-parent and a loop without creating a preview", async () => {
			const keep = await place("Ash Keep");
			const hall = await place("Entrance Hall", keep.id);
			const client = await connectedClient(createMockFetch(basisVector(0)));

			for (const parentEntityId of [keep.id, hall.id]) {
				const { isError, body } = await call(client, "update_entity", {
					campaignId,
					entityId: keep.id,
					parentEntityId,
				});
				expect(isError).toBe(true);
				expect(body.error.code).toBe("VALIDATION_ERROR");
			}
			expect(await previewCount()).toBe(0);
		});

		it("returns NOT_FOUND for another campaign's parent without creating a preview", async () => {
			const otherCampaign = await campaignService.create(db, {
				name: "Other Campaign",
				theme: "fantasy",
			});
			const outsider = await entityService.create(db, {
				campaignId: otherCampaign.id,
				name: "Castle Ravenloft",
				type: "location",
			});
			const hall = await place("Entrance Hall");
			const client = await connectedClient(createMockFetch(basisVector(0)));

			const { isError, body } = await call(client, "update_entity", {
				campaignId,
				entityId: hall.id,
				parentEntityId: outsider.id,
			});

			expect(isError).toBe(true);
			expect(body.error.code).toBe("NOT_FOUND");
			expect(await previewCount()).toBe(0);
			await deleteCampaignTree(db, otherCampaign.id);
		});

		it("rejects on confirm when the tree has changed since the preview", async () => {
			const keep = await place("Ash Keep");
			const hall = await place("Entrance Hall");
			const client = await connectedClient(createMockFetch(basisVector(0)));
			const { body } = await call(client, "update_entity", {
				campaignId,
				entityId: keep.id,
				parentEntityId: hall.id,
			});
			await entityService.update(db, {
				id: hall.id,
				campaignId,
				parentEntityId: keep.id,
			});

			const confirmed = await call(client, "confirm_update_entity", {
				token: body.token,
			});

			expect(confirmed.isError).toBe(true);
			expect(confirmed.body.error.code).toBe("VALIDATION_ERROR");
			const unchanged = await entityService.getById(db, campaignId, keep.id);
			expect(unchanged.parentEntityId).toBeNull();
		});
	});
});
