import {
	encounters,
	entities,
	writeRequests,
} from "@questlog/core/db/schema/index.js";
import {
	basisVector,
	deleteCampaignTree,
} from "@questlog/core/db/test-helpers.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import type { LlmService } from "@questlog/core/services/llm.service.js";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

/** Mock structured-extraction client returning a fixed creature list (mocks are the default per .claude/rules/backend.md). */
function createCreatureLlmService(
	creatures: Array<{ creatureName: string; count: number }>,
): Pick<LlmService, "callClaudeStructured"> {
	return {
		callClaudeStructured: vi.fn().mockResolvedValue({
			data: { creatures },
			usage: { inputTokens: 0, outputTokens: 0 },
		}),
	};
}

// confirm opens its own db.transaction() — explicit FK-safe cleanup instead of
// the raw BEGIN/ROLLBACK wrapper (.claude/rules/backend.md "Test DB pattern").
describe("generate_encounter / confirm_generate_encounter tools (T-174)", () => {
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
			type: "monster",
		});
		goblinId = goblin.id;
	});

	afterEach(async () => {
		await deleteCampaignTree(db, campaignId);
	});

	const creatures = [
		{ creatureName: "Goblin", count: 3 },
		{ creatureName: "Bugbear Chieftain", count: 1 },
	];

	async function preview(
		llmService = createCreatureLlmService(creatures),
		extra: Record<string, unknown> = {},
	) {
		const client = await connectedClient(
			createMockFetch(basisVector(0)),
			llmService,
		);
		const result = await client.callTool({
			name: "generate_encounter",
			arguments: {
				campaignId,
				name: "Bridge ambush",
				description: "Three goblins and a bugbear chieftain hold the bridge",
				...extra,
			},
		});
		return { client, result };
	}

	it("splits extracted creatures into roster matches and new-monster candidates", async () => {
		const { result } = await preview();

		expect(result.isError).toBeFalsy();
		const { token, preview: payload } = parse(result);
		expect(token).toEqual(expect.any(String));
		expect(payload.matched).toEqual([
			{
				entityId: goblinId,
				name: "Goblin",
				type: "monster",
				count: 3,
				requestedNames: ["Goblin"],
			},
		]);
		expect(payload.newMonsterCandidates).toEqual([
			{ name: "Bugbear Chieftain", count: 1 },
		]);
	});

	it.each([
		[100, false],
		[101, true],
	])("previews %i members, refused: %s", async (total, refused) => {
		// The one roster match ("Goblin") counts toward the limit too.
		const roster = [
			{ creatureName: "Goblin", count: 1 },
			...Array.from({ length: total - 1 }, (_, i) => ({
				creatureName: `Horror ${i}`,
				count: 1,
			})),
		];
		const { result } = await preview(createCreatureLlmService(roster));

		expect(Boolean(result.isError)).toBe(refused);
		if (refused) {
			expect(parse(result).error.code).toBe("VALIDATION_ERROR");
			expect(parse(result).error.message).toContain("101");
			expect(parse(result).error.message).toContain("100");
		}
	});

	it("persists nothing at preview time", async () => {
		await preview();

		const monsters = await db
			.select()
			.from(entities)
			.where(
				and(eq(entities.campaignId, campaignId), eq(entities.type, "monster")),
			);
		expect(monsters).toHaveLength(1);
		const listed = parse(
			await (await connectedClient(createMockFetch(basisVector(0)))).callTool({
				name: "list_encounters",
				arguments: { campaignId },
			}),
		);
		expect(listed).toHaveLength(0);
	});

	it("does not match a non-monster entity with the same name", async () => {
		await entityService.create(db, {
			campaignId,
			name: "Bugbear Chieftain",
			type: "npc",
		});

		const { result } = await preview();

		expect(parse(result).preview.newMonsterCandidates).toEqual([
			{ name: "Bugbear Chieftain", count: 1 },
		]);
	});

	it("merges repeated creatures into one entry and sums their counts", async () => {
		const { result } = await preview(
			createCreatureLlmService([
				{ creatureName: "Goblin", count: 2 },
				{ creatureName: "goblin", count: 1 },
				{ creatureName: "Ogre", count: 1 },
				{ creatureName: "Ogre", count: 1 },
			]),
		);

		const { preview: payload } = parse(result);
		expect(payload.matched).toEqual([
			{
				entityId: goblinId,
				name: "Goblin",
				type: "monster",
				count: 3,
				requestedNames: ["Goblin", "goblin"],
			},
		]);
		expect(payload.newMonsterCandidates).toEqual([{ name: "Ogre", count: 2 }]);
	});

	it("confirm creates the new monsters and saves a retrievable encounter", async () => {
		const { client, result } = await preview(undefined, {
			notes: "Rope bridge, fog",
		});
		const { token } = parse(result);

		const confirmed = await client.callTool({
			name: "confirm_generate_encounter",
			arguments: { token },
		});
		expect(confirmed.isError).toBeFalsy();
		const encounter = parse(confirmed);

		const monsters = await db
			.select()
			.from(entities)
			.where(
				and(eq(entities.campaignId, campaignId), eq(entities.type, "monster")),
			);
		expect(monsters.map((m) => m.name).sort()).toEqual([
			"Bugbear Chieftain",
			"Goblin",
		]);
		const bugbear = monsters.find((m) => m.name === "Bugbear Chieftain");

		const fetched = parse(
			await client.callTool({
				name: "get_encounter",
				arguments: { campaignId, encounterId: encounter.id },
			}),
		);
		expect(fetched.name).toBe("Bridge ambush");
		expect(fetched.notes).toBe("Rope bridge, fog");
		// Both member rows share the confirm transaction's timestamp, so row order is unspecified.
		expect(fetched.members).toHaveLength(2);
		expect(fetched.members).toEqual(
			expect.arrayContaining([
				{ entityId: goblinId, name: "Goblin", type: "monster", count: 3 },
				{
					entityId: bugbear?.id,
					name: "Bugbear Chieftain",
					type: "monster",
					count: 1,
				},
			]),
		);
	});

	it("rejects a second confirm of the same token", async () => {
		const { client, result } = await preview();
		const { token } = parse(result);
		await client.callTool({
			name: "confirm_generate_encounter",
			arguments: { token },
		});

		const again = await client.callTool({
			name: "confirm_generate_encounter",
			arguments: { token },
		});
		expect(again.isError).toBe(true);
		const saved = await db
			.select()
			.from(encounters)
			.where(eq(encounters.campaignId, campaignId));
		expect(saved).toHaveLength(1);
		const monsters = await db
			.select()
			.from(entities)
			.where(
				and(eq(entities.campaignId, campaignId), eq(entities.type, "monster")),
			);
		expect(monsters.map((m) => m.name).sort()).toEqual([
			"Bugbear Chieftain",
			"Goblin",
		]);
	});

	it("names the right confirm tool for a log_session token and saves nothing", async () => {
		const client = await connectedClient(createMockFetch(basisVector(0)));
		const { token } = parse(
			await client.callTool({
				name: "log_session",
				arguments: { campaignId, content: "The party crossed the bridge." },
			}),
		);

		const wrong = await client.callTool({
			name: "confirm_generate_encounter",
			arguments: { token },
		});

		expect(wrong.isError).toBe(true);
		expect(parse(wrong).error).toEqual({
			code: "VALIDATION_ERROR",
			message:
				"This token is from log_session. Confirm it with confirm_log_session.",
		});
		const saved = await db
			.select()
			.from(encounters)
			.where(eq(encounters.campaignId, campaignId));
		expect(saved).toHaveLength(0);

		const confirmed = await client.callTool({
			name: "confirm_log_session",
			arguments: { token },
		});
		expect(confirmed.isError).toBeFalsy();
	});

	async function monsterRows() {
		return db
			.select()
			.from(entities)
			.where(
				and(eq(entities.campaignId, campaignId), eq(entities.type, "monster")),
			);
	}

	async function pendingWrites() {
		return db
			.select()
			.from(writeRequests)
			.where(eq(writeRequests.campaignId, campaignId));
	}

	it("does not fold a hobgoblin, goblin boss or werewolf into roster monsters", async () => {
		await entityService.create(db, {
			campaignId,
			name: "Wolf",
			type: "monster",
		});

		const { result } = await preview(
			createCreatureLlmService([
				{ creatureName: "goblins", count: 3 },
				{ creatureName: "hobgoblin", count: 1 },
				{ creatureName: "goblin boss", count: 1 },
				{ creatureName: "werewolf", count: 1 },
			]),
		);

		const { preview: payload } = parse(result);
		expect(payload.matched).toEqual([
			{
				entityId: goblinId,
				name: "Goblin",
				type: "monster",
				count: 3,
				requestedNames: ["goblins"],
			},
		]);
		expect(payload.newMonsterCandidates).toEqual([
			{ name: "hobgoblin", count: 1 },
			{ name: "goblin boss", count: 1 },
			{ name: "werewolf", count: 1 },
		]);
	});

	it("merges singular and plural forms of one new creature", async () => {
		const { result } = await preview(
			createCreatureLlmService([
				{ creatureName: "harpy", count: 1 },
				{ creatureName: "Harpies", count: 2 },
			]),
		);

		expect(parse(result).preview.newMonsterCandidates).toEqual([
			{ name: "harpy", count: 3 },
		]);
	});

	it("previews one of two same-named monsters under different parents as matched", async () => {
		const ids: string[] = [];
		for (const lair of ["North Warren", "South Warren"]) {
			const parent = await entityService.create(db, {
				campaignId,
				name: lair,
				type: "location",
			});
			const kobold = await entityService.create(db, {
				campaignId,
				name: "Kobold",
				type: "monster",
				parentEntityId: parent.id,
			});
			ids.push(kobold.id);
		}

		const { result } = await preview(
			createCreatureLlmService([{ creatureName: "kobolds", count: 2 }]),
		);

		expect(result.isError).toBeFalsy();
		const { preview: payload } = parse(result);
		expect(payload.matched).toHaveLength(1);
		expect(ids).toContain(payload.matched[0].entityId);
		expect(payload.newMonsterCandidates).toEqual([]);
	});

	it.each([
		["a zero count", [{ creatureName: "Ogre", count: 0 }]],
		["a fractional count", [{ creatureName: "Ogre", count: 1.5 }]],
		["a non-numeric count", [{ creatureName: "Ogre", count: "two" }]],
		["a blank name", [{ creatureName: "  ", count: 1 }]],
		["an over-cap count", [{ creatureName: "Ogre", count: 1001 }]],
		[
			"duplicates that merge past the cap",
			[
				{ creatureName: "Goblin", count: 600 },
				{ creatureName: "goblins", count: 600 },
			],
		],
		["no creatures", []],
	])("rejects %s without staging a preview", async (_label, extracted) => {
		const { result } = await preview(
			createCreatureLlmService(
				extracted as Array<{ creatureName: string; count: number }>,
			),
		);

		expect(result.isError).toBe(true);
		expect(parse(result).error.code).toBe("VALIDATION_ERROR");
		expect(parse(result).token).toBeUndefined();
		expect(await pendingWrites()).toHaveLength(0);
	});

	it("accepts a count at the cap", async () => {
		const { result } = await preview(
			createCreatureLlmService([{ creatureName: "Goblin", count: 1000 }]),
		);

		expect(parse(result).preview.matched[0].count).toBe(1000);
	});

	it("records createdEntityIds in the applied result", async () => {
		const { client, result } = await preview();
		const { token } = parse(result);

		const confirmed = parse(
			await client.callTool({
				name: "confirm_generate_encounter",
				arguments: { token },
			}),
		);

		const bugbear = (await monsterRows()).find(
			(m) => m.name === "Bugbear Chieftain",
		);
		expect(confirmed.createdEntityIds).toEqual([bugbear?.id]);
		const [writeRequest] = await pendingWrites();
		expect(writeRequest?.appliedResult).toMatchObject({
			createdEntityIds: [bugbear?.id],
		});
	});
});
