import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
	campaigns,
	entities,
	inventoryItems,
	sessionEntities,
	sessions,
	statBlockTemplates,
} from "@questlog/core/db/schema/index.js";
import { createTestDb } from "@questlog/core/db/test-helpers.js";
import { createMemoryStorage } from "@questlog/core/services/storage.service.js";
import { createMcpServer } from "@questlog/mcp/server.js";
import { eq, sql } from "drizzle-orm";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { buildApp } from "../server.js";
import { authenticateTrpcRequests } from "../test-helpers.js";

const { db, close } = createTestDb();
const app = buildApp({ db });

beforeAll(async () => {
	await authenticateTrpcRequests(app, db);
	await app.ready();
});

afterAll(async () => {
	await app.close();
	await close();
});

describe("entity router", () => {
	let campaignId: string;

	beforeEach(async () => {
		await db.execute(sql`BEGIN`);
		const response = await app.inject({
			method: "POST",
			url: "/trpc/campaign.create",
			headers: { "content-type": "application/json" },
			payload: { json: { name: "Test Campaign", theme: "fantasy" } },
		});
		campaignId = response.json().result.data.json.id as string;
	});

	afterEach(async () => {
		await db.execute(sql`ROLLBACK`);
	});

	describe("entity.detectSpans", () => {
		it("returns empty array when no entities match", async () => {
			const response = await app.inject({
				method: "GET",
				url: `/trpc/entity.detectSpans?input=${encodeURIComponent(JSON.stringify({ json: { campaignId, text: "nothing here" } }))}`,
			});
			expect(response.statusCode).toBe(200);
			const spans = response.json().result.data.json as unknown[];
			expect(spans).toEqual([]);
		});

		it("detects entity in text and returns span", async () => {
			// Insert entity
			await db.execute(sql`
        INSERT INTO entities (campaign_id, name, type)
        VALUES (${campaignId}, 'Strahd', 'npc')
      `);
			const response = await app.inject({
				method: "GET",
				url: `/trpc/entity.detectSpans?input=${encodeURIComponent(JSON.stringify({ json: { campaignId, text: "Strahd ruled the land" } }))}`,
			});
			expect(response.statusCode).toBe(200);
			const spans = response.json().result.data.json as Array<{
				entityName: string;
			}>;
			expect(spans.length).toBe(1);
			expect(spans[0]?.entityName).toBe("Strahd");
		});
	});

	describe("entity.create", () => {
		it("creates entity and returns full entity row", async () => {
			const response = await app.inject({
				method: "POST",
				url: "/trpc/entity.create",
				headers: { "content-type": "application/json" },
				payload: {
					json: {
						campaignId,
						name: "Madam Eva",
						type: "npc",
						description: "The fortune teller",
					},
				},
			});
			expect(response.statusCode).toBe(200);
			const entity = response.json().result.data.json as {
				name: string;
				type: string;
				description: string;
			};
			expect(entity.name).toBe("Madam Eva");
			expect(entity.type).toBe("npc");
			expect(entity.description).toBe("The fortune teller");
		});

		it("allows duplicate entity names in same campaign", async () => {
			const payload = { json: { campaignId, name: "Innkeeper", type: "npc" } };
			const r1 = await app.inject({
				method: "POST",
				url: "/trpc/entity.create",
				headers: { "content-type": "application/json" },
				payload,
			});
			const r2 = await app.inject({
				method: "POST",
				url: "/trpc/entity.create",
				headers: { "content-type": "application/json" },
				payload,
			});
			expect(r1.statusCode).toBe(200);
			expect(r2.statusCode).toBe(200);
			const e1 = r1.json().result.data.json as { id: string };
			const e2 = r2.json().result.data.json as { id: string };
			expect(e1.id).not.toBe(e2.id);
		});
	});

	async function query(procedure: string, input: Record<string, unknown>) {
		const response = await app.inject({
			method: "GET",
			url: `/trpc/entity.${procedure}?input=${encodeURIComponent(JSON.stringify({ json: input }))}`,
		});
		const body = response.json();
		return {
			status: response.statusCode,
			data: body.result?.data.json,
			code: body.error?.json.data.code as string | undefined,
		};
	}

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

	async function otherCampaign() {
		const response = await app.inject({
			method: "POST",
			url: "/trpc/campaign.create",
			headers: { "content-type": "application/json" },
			payload: { json: { name: "Other Campaign", theme: "fantasy" } },
		});
		return response.json().result.data.json.id as string;
	}

	const names = (rows: Array<{ name: string }>) =>
		rows.map((row) => row.name).sort();

	describe("entity.list", () => {
		it("lists the campaign's active entities, filtered by type and parent", async () => {
			const town = await addEntity("Barovia", { type: "location" });
			await addEntity("Ismark", { parentEntityId: town.id });
			await addEntity("Ireena");

			const all = await query("list", { campaignId });
			expect(all.status).toBe(200);
			expect(names(all.data)).toEqual(["Barovia", "Ireena", "Ismark"]);
			const npcs = await query("list", { campaignId, type: "npc" });
			expect(names(npcs.data)).toEqual(["Ireena", "Ismark"]);
			const children = await query("list", {
				campaignId,
				parentEntityId: town.id,
			});
			expect(names(children.data)).toEqual(["Ismark"]);
		});

		it("returns an empty list when nothing matches", async () => {
			const result = await query("list", { campaignId, type: "faction" });
			expect(result.status).toBe(200);
			expect(result.data).toEqual([]);
		});

		it("includes archived entities only with includeArchived", async () => {
			await addEntity("Old Bones", { status: "archived" });

			expect((await query("list", { campaignId })).data).toEqual([]);
			const withArchived = await query("list", {
				campaignId,
				includeArchived: true,
			});
			expect(names(withArchived.data)).toEqual(["Old Bones"]);
		});

		it("never lists another campaign's entity", async () => {
			await addEntity("Ireena");
			const other = await otherCampaign();

			const result = await query("list", {
				campaignId: other,
				includeArchived: true,
			});
			expect(result.data).toEqual([]);
		});
	});

	describe("entity.getById", () => {
		it("returns the entity with its items", async () => {
			const npc = await addEntity("Ireena");
			await db
				.insert(inventoryItems)
				.values({ campaignId, name: "Locket", ownerEntityId: npc.id });

			const result = await query("getById", { campaignId, entityId: npc.id });
			expect(result.status).toBe(200);
			expect(result.data.name).toBe("Ireena");
			expect(names(result.data.items)).toEqual(["Locket"]);
		});

		it("is NOT_FOUND for an unknown id", async () => {
			const result = await query("getById", {
				campaignId,
				entityId: "00000000-0000-0000-0000-000000000000",
			});
			expect(result.code).toBe("NOT_FOUND");
		});

		it("returns an archived entity with its status", async () => {
			const npc = await addEntity("Old Bones", { status: "archived" });

			const result = await query("getById", { campaignId, entityId: npc.id });
			expect(result.data.status).toBe("archived");
		});

		it("is NOT_FOUND for another campaign's entity", async () => {
			const npc = await addEntity("Ireena");

			const result = await query("getById", {
				campaignId: await otherCampaign(),
				entityId: npc.id,
			});
			expect(result.code).toBe("NOT_FOUND");
		});

		it("requires entityId", async () => {
			const result = await query("getById", { campaignId });
			expect(result.code).toBe("BAD_REQUEST");
		});
	});

	describe("entity.getByName", () => {
		it("returns the entity and how it matched", async () => {
			const npc = await addEntity("Ireena");

			const result = await query("getByName", { campaignId, name: "Ireena" });
			expect(result.status).toBe(200);
			expect(result.data.status).toBe("found");
			expect(result.data.entity.id).toBe(npc.id);
			expect(result.data.entity.match).toEqual({
				type: "exact",
				score: 1,
				query: "Ireena",
			});
		});

		it("is NOT_FOUND for an unknown name", async () => {
			const result = await query("getByName", { campaignId, name: "Nobody" });
			expect(result.code).toBe("NOT_FOUND");
		});

		it("finds an archived entity only with includeArchived", async () => {
			await addEntity("Old Bones", { status: "archived" });

			const without = await query("getByName", {
				campaignId,
				name: "Old Bones",
			});
			expect(without.code).toBe("NOT_FOUND");
			const withArchived = await query("getByName", {
				campaignId,
				name: "Old Bones",
				includeArchived: true,
			});
			expect(withArchived.data.entity.status).toBe("archived");
		});

		it("is NOT_FOUND for another campaign's entity", async () => {
			await addEntity("Ireena");

			const result = await query("getByName", {
				campaignId: await otherCampaign(),
				name: "Ireena",
			});
			expect(result.code).toBe("NOT_FOUND");
		});

		it("answers ambiguous with both candidates for a name under two parents", async () => {
			const north = await addEntity("Northgate", { type: "location" });
			const south = await addEntity("Southgate", { type: "location" });
			const a = await addEntity("Gatekeeper", { parentEntityId: north.id });
			const b = await addEntity("Gatekeeper", { parentEntityId: south.id });

			const result = await query("getByName", {
				campaignId,
				name: "Gatekeeper",
			});
			expect(result.status).toBe(200);
			expect(result.data.status).toBe("ambiguous");
			expect(
				(result.data.candidates as Array<{ id: string }>)
					.map((c) => c.id)
					.sort(),
			).toEqual([a.id, b.id].sort());
		});

		it("requires name", async () => {
			const result = await query("getByName", { campaignId });
			expect(result.code).toBe("BAD_REQUEST");
		});
	});

	describe("entity.sessions", () => {
		async function addAppearance(entityId: string) {
			const [session] = await db
				.insert(sessions)
				.values({ campaignId, sessionNumber: 1, content: "notes" })
				.returning();
			await db.insert(sessionEntities).values({
				sessionId: session?.id as string,
				entityId,
				matchType: "confirmed",
			});
			return session?.id as string;
		}

		it("returns the sessions the entity appeared in", async () => {
			const npc = await addEntity("Ireena");
			const sessionId = await addAppearance(npc.id);

			const result = await query("sessions", { campaignId, entityId: npc.id });
			expect(result.status).toBe(200);
			expect(result.data).toEqual([
				expect.objectContaining({ id: sessionId, sessionNumber: 1 }),
			]);
		});

		it("is NOT_FOUND for an unknown entity", async () => {
			const result = await query("sessions", {
				campaignId,
				entityId: "00000000-0000-0000-0000-000000000000",
			});
			expect(result.code).toBe("NOT_FOUND");
		});

		it("still returns an archived entity's sessions", async () => {
			const npc = await addEntity("Old Bones", { status: "archived" });
			const sessionId = await addAppearance(npc.id);

			const result = await query("sessions", { campaignId, entityId: npc.id });
			expect(result.data).toEqual([expect.objectContaining({ id: sessionId })]);
		});

		it("is NOT_FOUND for another campaign's entity", async () => {
			const npc = await addEntity("Ireena");
			await addAppearance(npc.id);

			const result = await query("sessions", {
				campaignId: await otherCampaign(),
				entityId: npc.id,
			});
			expect(result.code).toBe("NOT_FOUND");
		});
	});

	describe("parity with the MCP tools", () => {
		// Its own few lines, not `connectedClient`: that opens a second database
		// connection, which can't see rows inside this file's transaction.
		async function callTool(name: string, args: Record<string, unknown>) {
			const server = createMcpServer({
				db,
				fetchFn: () => Promise.reject(new Error("no network in this test")),
				storage: createMemoryStorage(),
				llmService: {
					callClaudeStructured: () =>
						Promise.reject(new Error("no model in this test")),
				},
			});
			const client = new Client({ name: "test-client", version: "0.0.0" });
			const [clientTransport, serverTransport] =
				InMemoryTransport.createLinkedPair();
			await Promise.all([
				client.connect(clientTransport),
				server.connect(serverTransport),
			]);
			const result = await client.callTool({ name, arguments: args });
			await client.close();
			const content = result.content as Array<{ text: string }>;
			return JSON.parse(content[0]?.text ?? "{}");
		}

		async function seedMonster() {
			// Without a template the tool answers with no `statBlock` at all.
			const [template] = await db
				.insert(statBlockTemplates)
				.values({ name: "Parity template", html: "<p>{{name}}</p>" })
				.returning();
			await db
				.update(campaigns)
				.set({ statBlockTemplateId: template?.id })
				.where(eq(campaigns.id, campaignId));
			const ally = await addEntity("Rahadin");
			const monster = await addEntity("Strahd", {
				type: "monster",
				armorClass: 16,
				hitPoints: 144,
				linkedEntityId: ally.id,
			});
			await addEntity("Vampire Spawn", {
				type: "monster",
				parentEntityId: monster.id,
			});
			await db.insert(inventoryItems).values([
				{ campaignId, name: "Signet Ring", ownerEntityId: monster.id },
				{ campaignId, name: "Cape", ownerEntityId: monster.id },
			]);
			return monster;
		}

		it("getById and getByName answer as get_entity does, but for statBlock", async () => {
			const monster = await seedMonster();

			const byId = await query("getById", {
				campaignId,
				entityId: monster.id,
			});
			const { statBlock, ...toolById } = await callTool("get_entity", {
				campaignId,
				entityId: monster.id,
			});
			expect(statBlock).toEqual({ text: "Strahd" });
			expect(toolById.items).toHaveLength(2);
			expect(toolById.linkedEntity.name).toBe("Rahadin");
			expect(toolById.children).toHaveLength(1);
			expect(byId.data).toEqual(toolById);

			const byName = await query("getByName", { campaignId, name: "Strahd" });
			const { statBlock: _, ...toolByName } = await callTool("get_entity", {
				campaignId,
				name: "Strahd",
			});
			expect(toolByName.match).toBeDefined();
			expect(byName.data).toEqual({ status: "found", entity: toolByName });
		});

		it("list returns the same rows as list_entities", async () => {
			await seedMonster();

			const web = await query("list", { campaignId });
			const tool = await callTool("list_entities", { campaignId });
			expect(tool.entities).toHaveLength(3);
			expect(web.data).toEqual(tool.entities);
		});
	});
});
