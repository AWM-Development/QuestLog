import { itemTemplates } from "@questlog/core/db/schema/index.js";
import { basisVector } from "@questlog/core/db/test-helpers.js";
import { inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	connectedClient,
	createMockFetch,
	db,
	parse,
} from "../test-helpers.js";

describe("item template tools", () => {
	let client: Awaited<ReturnType<typeof connectedClient>>;
	let templateIds: string[];

	beforeEach(async () => {
		templateIds = [];
		client = await connectedClient(createMockFetch(basisVector(0)));
	});

	afterEach(async () => {
		if (templateIds.length > 0) {
			await db
				.delete(itemTemplates)
				.where(inArray(itemTemplates.id, templateIds));
		}
	});

	async function create(args: Record<string, unknown>) {
		const result = await client.callTool({
			name: "create_item_template",
			arguments: args,
		});
		expect(result.isError).toBeFalsy();
		const template = parse(result);
		templateIds.push(template.id);
		return template;
	}

	async function listMine() {
		const listed = parse(
			await client.callTool({ name: "list_item_templates" }),
		);
		return listed.filter((t: { id: string }) => templateIds.includes(t.id));
	}

	it("creates and lists a template with every field", async () => {
		const fields = {
			name: "Flame Tongue",
			category: "weapon",
			rarity: "rare",
			baseValue: 2_147_483_647,
			weight: 0,
			description: "A sword wreathed in fire.",
			properties: { damage: "2d6 fire", tags: ["magic"] },
		};

		const template = await create(fields);

		expect(template).toMatchObject(fields);
		expect(await listMine()).toEqual([template]);
	});

	it("creates and lists a template with only the required fields", async () => {
		const template = await create({ name: "Rope", category: "other" });

		expect(template).toMatchObject({
			rarity: null,
			baseValue: null,
			weight: null,
			description: null,
			properties: {},
		});
		expect(await listMine()).toEqual([template]);
	});

	it.each(["baseValue", "weight"])(
		"rejects a %s above what the column holds",
		async (field) => {
			const result = await client.callTool({
				name: "create_item_template",
				arguments: {
					name: "Too Big",
					category: "other",
					[field]: 2_147_483_648,
				},
			});

			expect(result.isError).toBe(true);
			// The input schema refuses it, naming the field, before any insert.
			expect(JSON.stringify(result.content)).toContain("Input validation");
			expect(JSON.stringify(result.content)).toContain(field);
		},
	);
});
