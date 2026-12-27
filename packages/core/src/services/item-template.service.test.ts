import { inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { itemTemplates } from "../db/schema/index.js";
import { createTestDb } from "../db/test-helpers.js";
import { NotFoundError } from "../lib/errors.js";
import { itemTemplateService } from "./item-template.service.js";

const { db, close } = createTestDb();
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

afterAll(async () => {
	await close();
});

describe("itemTemplateService", () => {
	let templateIds: string[];

	beforeEach(() => {
		templateIds = [];
	});

	afterEach(async () => {
		if (templateIds.length > 0) {
			await db
				.delete(itemTemplates)
				.where(inArray(itemTemplates.id, templateIds));
		}
	});

	async function createTemplate(
		input: Parameters<typeof itemTemplateService.create>[1],
	) {
		const template = await itemTemplateService.create(db, input);
		templateIds.push(template.id);
		return template;
	}

	it("create + list round-trips, newest first", async () => {
		const bare = await createTemplate({ name: "Rope", category: "other" });
		const full = await createTemplate({
			name: "Flame Tongue",
			category: "weapon",
			rarity: "rare",
			baseValue: 5000,
			weight: 3,
			description: "A sword wreathed in fire.",
			properties: { damage: "2d6 fire", attunement: true },
		});

		const listed = (await itemTemplateService.list(db)).filter((t) =>
			templateIds.includes(t.id),
		);

		expect(listed).toEqual([full, bare]);
		expect(full).toMatchObject({
			name: "Flame Tongue",
			category: "weapon",
			rarity: "rare",
			baseValue: 5000,
			weight: 3,
			description: "A sword wreathed in fire.",
			properties: { damage: "2d6 fire", attunement: true },
		});
		expect(bare).toMatchObject({
			rarity: null,
			baseValue: null,
			weight: null,
			description: null,
			properties: {},
		});
	});

	it("getById returns the template, and NotFoundError when missing", async () => {
		const template = await createTemplate({
			name: "Rope",
			category: "other",
		});

		await expect(itemTemplateService.getById(db, template.id)).resolves.toEqual(
			template,
		);
		await expect(itemTemplateService.getById(db, UNKNOWN_ID)).rejects.toThrow(
			NotFoundError,
		);
	});
});
