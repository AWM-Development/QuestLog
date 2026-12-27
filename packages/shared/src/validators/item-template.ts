import { z } from "zod";

// The most a Postgres `integer` column holds.
const columnInt = z.number().int().min(0).max(2_147_483_647);

export const CreateItemTemplateInput = z.object({
	name: z.string().min(1).max(200),
	category: z.string().min(1).max(50),
	rarity: z.string().max(50).optional(),
	baseValue: columnInt.optional(),
	weight: columnInt.optional(),
	description: z.string().max(2000).optional(),
	properties: z.record(z.unknown()).optional(),
});
export type CreateItemTemplateInput = z.infer<typeof CreateItemTemplateInput>;
