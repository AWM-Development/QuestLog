import { encounters, writeRequests } from "@questlog/core/db/schema/index.js";
import {
	basisVector,
	deleteCampaignTree,
} from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { encounterService } from "@questlog/core/services/encounter.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

// save_encounter opens its own db.transaction() — explicit FK-safe cleanup
// instead of the raw BEGIN/ROLLBACK wrapper, same as add-item.test.ts.
describe("save_encounter / list_encounters / get_encounter tools", () => {
	let campaignId: string;
	let goblinId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
		const goblin = await entityService.create(db, {
			campaignId,
			name: "Goblin",
			type: "npc",
		});
		goblinId = goblin.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	it("defaults a member's count to 1 and round-trips through list/get", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));

		const saved = await client.callTool({
			name: "save_encounter",
			arguments: {
				campaignId,
				name: "Bridge ambush",
				members: [{ entityId: goblinId }],
			},
		});
		expect(saved.isError).toBeFalsy();
		const encounter = parse(saved);

		const listed = parse(
			await client.callTool({
				name: "list_encounters",
				arguments: { campaignId },
			}),
		);
		expect(listed).toHaveLength(1);
		expect(listed[0].memberCount).toBe(1);

		const fetched = parse(
			await client.callTool({
				name: "get_encounter",
				arguments: { campaignId, encounterId: encounter.id },
			}),
		);
		expect(fetched.members).toEqual([
			expect.objectContaining({ entityId: goblinId, name: "Goblin", count: 1 }),
		]);
	});

	it("save_encounter returns NOT_FOUND for an unknown entityId", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "save_encounter",
			arguments: {
				campaignId,
				name: "Bad roster",
				members: [{ entityId: "00000000-0000-4000-8000-000000000000" }],
			},
		});
		expect(result.isError).toBe(true);
		expect(parse(result).error.code).toBe("NOT_FOUND");
	});

	it("get_encounter returns NOT_FOUND for an unknown encounterId", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_encounter",
			arguments: {
				campaignId,
				encounterId: "00000000-0000-4000-8000-000000000000",
			},
		});
		expect(result.isError).toBe(true);
		expect(parse(result).error.code).toBe("NOT_FOUND");
	});
});

describe("update_encounter / delete_encounter tools (T-191)", () => {
	const unknownId = "00000000-0000-4000-8000-000000000000";
	let campaignId: string;
	let goblinId: string;
	let ogreId: string;
	let encounterId: string;

	beforeEach(async () => {
		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
		const goblin = await entityService.create(db, {
			campaignId,
			name: "Goblin",
			type: "npc",
		});
		goblinId = goblin.id;
		const ogre = await entityService.create(db, {
			campaignId,
			name: "Ogre",
			type: "npc",
		});
		ogreId = ogre.id;
		const encounter = await encounterService.save(db, {
			campaignId,
			name: "Bridge ambush",
			notes: "Reeds hide them",
			members: [{ entityId: goblinId, count: 2 }],
		});
		encounterId = encounter.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	async function call(name: string, args: Record<string, unknown>) {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		return client.callTool({ name, arguments: args });
	}

	function stored() {
		return encounterService.getById(db, campaignId, encounterId);
	}

	async function pendingPreviews() {
		return db
			.select()
			.from(writeRequests)
			.where(eq(writeRequests.campaignId, campaignId));
	}

	it("update_encounter previews only the changed fields and persists nothing until confirm", async () => {
		const before = await stored();
		const result = await call("update_encounter", {
			campaignId,
			encounterId,
			notes: null,
			members: [{ entityId: ogreId }],
		});

		expect(result.isError).toBeFalsy();
		const { token, preview } = parse(result);
		expect(preview.before).toEqual({
			notes: "Reeds hide them",
			members: [{ entityId: goblinId, name: "Goblin", count: 2 }],
		});
		expect(preview.after).toEqual({
			notes: null,
			members: [{ entityId: ogreId, name: "Ogre", count: 1 }],
		});
		expect(await stored()).toEqual(before);

		const confirmed = await call("confirm_update_encounter", { token });
		expect(confirmed.isError).toBeFalsy();
		const after = await stored();
		expect(after.name).toBe("Bridge ambush");
		expect(after.notes).toBeNull();
		expect(after.members).toEqual([
			expect.objectContaining({ entityId: ogreId, count: 1 }),
		]);
	});

	it("update_encounter leaves the roster alone when only the name changes", async () => {
		const { token, preview } = parse(
			await call("update_encounter", {
				campaignId,
				encounterId,
				name: "Ford ambush",
			}),
		);
		expect(preview.before).toEqual({ name: "Bridge ambush" });
		expect(preview.after).toEqual({ name: "Ford ambush" });

		await call("confirm_update_encounter", { token });
		const after = await stored();
		expect(after.name).toBe("Ford ambush");
		expect(after.members).toEqual([
			expect.objectContaining({ entityId: goblinId, count: 2 }),
		]);
	});

	it.each([
		["no field to change", {}, "VALIDATION_ERROR"],
		["an unknown member", { members: [{ entityId: unknownId }] }, "NOT_FOUND"],
		[
			"an unknown encounter",
			{ encounterId: unknownId, name: "Nope" },
			"NOT_FOUND",
		],
	])("update_encounter makes no preview for %s", async (_, args, code) => {
		const result = await call("update_encounter", {
			campaignId,
			encounterId,
			...args,
		});

		expect(result.isError).toBe(true);
		expect(parse(result).error.code).toBe(code);
		expect(await pendingPreviews()).toEqual([]);
	});

	it("delete_encounter previews the roster and persists nothing until confirm", async () => {
		const result = await call("delete_encounter", { campaignId, encounterId });

		expect(result.isError).toBeFalsy();
		const { token, preview } = parse(result);
		expect(preview).toMatchObject({
			name: "Bridge ambush",
			notes: "Reeds hide them",
			members: [{ entityId: goblinId, name: "Goblin", count: 2 }],
		});
		expect((await stored()).members).toHaveLength(1);

		const confirmed = await call("confirm_delete_encounter", { token });
		expect(confirmed.isError).toBeFalsy();
		expect(
			await db
				.select()
				.from(encounters)
				.where(eq(encounters.campaignId, campaignId)),
		).toEqual([]);
	});

	it("delete_encounter returns NOT_FOUND for an unknown encounter", async () => {
		const result = await call("delete_encounter", {
			campaignId,
			encounterId: unknownId,
		});

		expect(parse(result).error.code).toBe("NOT_FOUND");
		expect(await pendingPreviews()).toEqual([]);
	});

	it.each([
		["confirm_update_encounter", "update_encounter", { name: "Too late" }],
		["confirm_delete_encounter", "delete_encounter", {}],
	])(
		"%s returns NOT_FOUND when the encounter was deleted after the preview",
		async (confirmTool, previewTool, args) => {
			const { token } = parse(
				await call(previewTool, { campaignId, encounterId, ...args }),
			);
			await encounterService.delete(db, campaignId, encounterId);

			const result = await call(confirmTool, { token });

			expect(result.isError).toBe(true);
			expect(parse(result).error.code).toBe("NOT_FOUND");
		},
	);
});
