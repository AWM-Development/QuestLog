import type { CreateItemTemplateInput } from "@questlog/shared";
import { desc, eq } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { itemTemplates } from "../db/schema/index.js";
import { NotFoundError } from "../lib/errors.js";
import { first } from "../lib/utils.js";

export const itemTemplateService = {
	async create(db: Database, input: CreateItemTemplateInput) {
		const rows = await db.insert(itemTemplates).values(input).returning();
		return first(rows);
	},

	async list(db: Database) {
		return db
			.select()
			.from(itemTemplates)
			.orderBy(desc(itemTemplates.createdAt));
	},

	async getById(db: Database, id: string) {
		const rows = await db
			.select()
			.from(itemTemplates)
			.where(eq(itemTemplates.id, id));
		if (rows.length === 0) {
			throw new NotFoundError("ItemTemplate", id);
		}
		return first(rows);
	},
};
