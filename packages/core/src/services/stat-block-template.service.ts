import { desc, eq } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { statBlockTemplates } from "../db/schema/index.js";
import { NotFoundError } from "../lib/errors.js";
import { first } from "../lib/utils.js";

export const statBlockTemplateService = {
	async create(db: Database, input: { name: string; html: string }) {
		const rows = await db
			.insert(statBlockTemplates)
			.values({ name: input.name, html: input.html })
			.returning();
		return first(rows);
	},

	async list(db: Database) {
		return db
			.select()
			.from(statBlockTemplates)
			.orderBy(desc(statBlockTemplates.createdAt));
	},

	async getById(db: Database, id: string) {
		const rows = await db
			.select()
			.from(statBlockTemplates)
			.where(eq(statBlockTemplates.id, id));
		if (rows.length === 0) {
			throw new NotFoundError("StatBlockTemplate", id);
		}
		return first(rows);
	},
};
