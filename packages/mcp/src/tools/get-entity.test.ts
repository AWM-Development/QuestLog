import { basisVector } from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { inventoryService } from "@questlog/core/services/inventory.service.js";
import { statBlockTemplateService } from "@questlog/core/services/stat-block-template.service.js";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectedClient, createMockFetch, db } from "../test-helpers.js";

describe("get_entity tool", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		vi.clearAllMocks();

		const campaign = await campaignService.create(db, {
			name: "Ashfall Primer Campaign",
			theme: "fantasy",
		});
		campaignId = campaign.id;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	async function location(name: string, parentEntityId?: string) {
		return entityService.create(db, {
			campaignId,
			name,
			type: "location",
			parentEntityId,
		});
	}

	async function getEntity(args: Record<string, unknown>) {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, ...args },
		});
		const content = result.content as Array<{ type: string; text: string }>;
		return { isError: result.isError, text: content[0]?.text ?? "{}" };
	}

	it("returns the seeded entity by entityId", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.id).toBe(entity.id);
		expect(payload.name).toBe("Mira Duskwood");
	});

	it("surfaces attributes set on the entity (e.g. extractedFrom, T-081)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Vespera Nightveil",
			type: "npc",
			attributes: { extractedFrom: "00000000-0000-0000-0000-000000000000" },
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.attributes).toEqual({
			extractedFrom: "00000000-0000-0000-0000-000000000000",
		});
	});

	it("includes the entity's dmNotes field, matching the seeded value (T-162)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Izek Strazni",
			type: "npc",
			dmNotes: "Secretly working for Strahd.",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.dmNotes).toBe("Secretly working for Strahd.");
	});

	it("returns the correct entity by name with a deliberate typo via fuzzy match", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, name: "Mria Duskwood" },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.id).toBe(entity.id);
	});

	it("returns a structured not-found error for a nonexistent entityId", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const unknownEntityId = "00000000-0000-0000-0000-000000000000";

		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: unknownEntityId },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.error.code).toBe("NOT_FOUND");
	});

	it("returns a structured not-found error for a nonexistent name", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));

		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, name: "Zzyzx Nonexistent" },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.error.code).toBe("NOT_FOUND");
	});

	it("rejects a call providing both entityId and name", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));

		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id, name: "Mira Duskwood" },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		expect(content[0]?.text).toMatch(/Exactly one of entityId or name/);
	});

	it("rejects a call providing neither entityId nor name", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));

		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId },
		});

		expect(result.isError).toBe(true);
		const content = result.content as Array<{ type: string; text: string }>;
		expect(content[0]?.text).toMatch(/Exactly one of entityId or name/);
	});

	it("returns not-found by name against an archived entity by default, but resolves it with includeArchived", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});
		await entityService.archive(db, campaignId, entity.id);

		const client = await connectedClient(createMockFetch(basisVector(0)));

		const defaultResult = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, name: "Mira Duskwood" },
		});
		expect(defaultResult.isError).toBe(true);
		const defaultContent = defaultResult.content as Array<{
			type: string;
			text: string;
		}>;
		expect(JSON.parse(defaultContent[0]?.text ?? "{}").error.code).toBe(
			"NOT_FOUND",
		);

		const includeResult = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, name: "Mira Duskwood", includeArchived: true },
		});
		expect(includeResult.isError).toBeFalsy();
		const includeContent = includeResult.content as Array<{
			type: string;
			text: string;
		}>;
		expect(JSON.parse(includeContent[0]?.text ?? "{}").id).toBe(entity.id);
	});

	it("resolves an archived entity by entityId regardless of includeArchived", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});
		await entityService.archive(db, campaignId, entity.id);

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		expect(JSON.parse(content[0]?.text ?? "{}").id).toBe(entity.id);
	});

	it("includes an entity's assigned inventory items (T-144)", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "pc",
		});
		await inventoryService.addItem(db, {
			campaignId,
			name: "Longsword",
			ownerEntityId: entity.id,
		});
		await inventoryService.addItem(db, {
			campaignId,
			name: "Torch",
			ownerEntityId: entity.id,
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.items).toHaveLength(2);
		expect(payload.items.map((i: { name: string }) => i.name).sort()).toEqual([
			"Longsword",
			"Torch",
		]);
	});

	it("returns an empty items array for an entity with no inventory", async () => {
		const entity = await entityService.create(db, {
			campaignId,
			name: "Mira Duskwood",
			type: "npc",
		});

		const client = await connectedClient(createMockFetch(basisVector(0)));
		const result = await client.callTool({
			name: "get_entity",
			arguments: { campaignId, entityId: entity.id },
		});

		expect(result.isError).toBeFalsy();
		const content = result.content as Array<{ type: string; text: string }>;
		const payload = JSON.parse(content[0]?.text ?? "{}");
		expect(payload.items).toEqual([]);
	});

	describe("sub-entities (T-184)", () => {
		async function twoVaults() {
			const crypt = await location("Sunken Crypt");
			const keep = await location("Ashen Keep");
			const cryptVault = await location("Vault", crypt.id);
			const keepVault = await location("Vault", keep.id);
			return { crypt, keep, cryptVault, keepVault };
		}

		it("returns the child under parentEntityId when names collide", async () => {
			const { keep, keepVault } = await twoVaults();

			const result = await getEntity({
				name: "Vault",
				parentEntityId: keep.id,
			});

			expect(result.isError).toBeFalsy();
			expect(JSON.parse(result.text).id).toBe(keepVault.id);
		});

		it("returns AMBIGUOUS_ENTITY listing both for a cross-parent name tie", async () => {
			const { cryptVault, keepVault } = await twoVaults();

			const result = await getEntity({ name: "Vault" });

			expect(result.isError).toBe(true);
			const { error } = JSON.parse(result.text);
			expect(error.code).toBe("AMBIGUOUS_ENTITY");
			expect(error.candidates.map((c: { id: string }) => c.id).sort()).toEqual(
				[cryptVault.id, keepVault.id].sort(),
			);
		});

		it("rejects parentEntityId together with entityId", async () => {
			const { crypt, cryptVault } = await twoVaults();

			const result = await getEntity({
				entityId: cryptVault.id,
				parentEntityId: crypt.id,
			});

			expect(result.isError).toBe(true);
			expect(result.text).toMatch(/parentEntityId is only valid with name/);
			expect(JSON.parse(result.text).error.code).toBe("VALIDATION_ERROR");
		});

		it("includes a children summary on a parent", async () => {
			const crypt = await location("Sunken Crypt");
			const vault = await location("Vault", crypt.id);
			const ossuary = await location("Ossuary", crypt.id);

			const result = await getEntity({ entityId: crypt.id });

			const { children } = JSON.parse(result.text);
			expect(children).toHaveLength(2);
			expect(children).toEqual(
				expect.arrayContaining([
					{ id: vault.id, name: "Vault", type: "location" },
					{ id: ossuary.id, name: "Ossuary", type: "location" },
				]),
			);
		});

		it("omits children when there are none", async () => {
			const crypt = await location("Sunken Crypt");

			const result = await getEntity({ entityId: crypt.id });

			expect(JSON.parse(result.text)).not.toHaveProperty("children");
		});

		it("lists archived children only with includeArchived", async () => {
			const crypt = await location("Sunken Crypt");
			const vault = await location("Vault", crypt.id);
			await entityService.archive(db, campaignId, vault.id);

			const hidden = await getEntity({ entityId: crypt.id });
			const shown = await getEntity({
				entityId: crypt.id,
				includeArchived: true,
			});

			expect(JSON.parse(hidden.text)).not.toHaveProperty("children");
			expect(JSON.parse(shown.text).children).toEqual([
				{ id: vault.id, name: "Vault", type: "location" },
			]);
		});
	});

	describe("match quality (T-188)", () => {
		const missing = "Ash Keep — Caldera Heat";

		it("flags a fuzzy match with its score and the query", async () => {
			const keep = await location("Ash Keep");

			const result = await getEntity({ name: missing });

			const payload = JSON.parse(result.text);
			expect(payload.id).toBe(keep.id);
			expect(payload.match).toMatchObject({ type: "fuzzy", query: missing });
			expect(payload.match.score).toBeLessThan(1);
		});

		it("returns NOT_FOUND for a fuzzy-only match with exact: true", async () => {
			await location("Ash Keep");

			const result = await getEntity({ name: missing, exact: true });

			expect(result.isError).toBe(true);
			expect(JSON.parse(result.text).error.code).toBe("NOT_FOUND");
		});

		it("reports exact with score 1 despite case and outer spaces", async () => {
			await location("Ash Keep");

			const result = await getEntity({ name: "  ash keep " });

			expect(JSON.parse(result.text).match).toEqual({
				type: "exact",
				score: 1,
				query: "  ash keep ",
			});
		});

		it("returns the exact name over a longer one", async () => {
			const keep = await location("Ash Keep");
			await location("Ash Keep Gate");

			const result = await getEntity({ name: "Ash Keep" });

			expect(JSON.parse(result.text).id).toBe(keep.id);
		});

		it("omits match on an entityId lookup", async () => {
			const keep = await location("Ash Keep");

			const result = await getEntity({ entityId: keep.id });

			expect(JSON.parse(result.text)).not.toHaveProperty("match");
		});

		it("rejects exact together with entityId", async () => {
			const keep = await location("Ash Keep");

			const result = await getEntity({ entityId: keep.id, exact: true });

			expect(result.isError).toBe(true);
			expect(result.text).toMatch(/exact is only valid with name/);
			expect(JSON.parse(result.text).error.code).toBe("VALIDATION_ERROR");
		});
	});

	describe("stat block (T-177)", () => {
		async function selectTemplate() {
			const template = await statBlockTemplateService.create(db, {
				name: "Compact",
				html: "<h1>{{name}}</h1><p>AC {{armorClass}}</p>",
			});
			await campaignService.setStatBlockTemplate(db, campaignId, template.id);
		}

		async function lookUp(
			type: "monster" | "npc",
			stats: { armorClass?: number; hitPoints?: number } = {
				armorClass: 15,
				hitPoints: 52,
			},
		) {
			const entity = await entityService.create(db, {
				campaignId,
				name: "Ashfang",
				type,
				...stats,
			});
			const result = await getEntity({ entityId: entity.id });
			expect(result.isError).toBeFalsy();
			return JSON.parse(result.text);
		}

		it("attaches the rendered text for a stat-blocked monster", async () => {
			await selectTemplate();

			const payload = await lookUp("monster");

			expect(payload.statBlock).toEqual({ text: "# Ashfang\nAC 15" });
		});

		it("omits statBlock with no template selected", async () => {
			expect(await lookUp("monster")).not.toHaveProperty("statBlock");
		});

		it("omits statBlock on a monster with no stat-block fields", async () => {
			await selectTemplate();

			expect(await lookUp("monster", {})).not.toHaveProperty("statBlock");
		});

		it("omits statBlock on a non-monster", async () => {
			await selectTemplate();

			expect(await lookUp("npc")).not.toHaveProperty("statBlock");
		});
	});
});
