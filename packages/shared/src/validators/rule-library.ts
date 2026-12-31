import { z } from "zod";
import {
	RULE_ENTRY_KINDS,
	RULE_SET_KINDS,
	RULE_SET_STATUSES,
} from "../constants/index.js";
import { StatBlockInput } from "./entity.js";
import { CreateItemTemplateInput } from "./item-template.js";

const ruleKey = z.string().min(1).max(200);
const ruleName = z.string().min(1).max(200);

export const RuleSetInput = z.object({
	key: ruleKey,
	name: ruleName,
	kind: z.enum(RULE_SET_KINDS),
	gameSystem: z.string().max(200).optional(),
	edition: z.string().max(50).optional(),
	creditText: z.string().max(2000).optional(),
	status: z.enum(RULE_SET_STATUSES).default("active"),
});
export type RuleSetInput = z.input<typeof RuleSetInput>;

// `.strict()` so that a misspelled field is refused rather than dropped.
export const SpellFields = z
	.object({
		level: z.number().int().min(0).max(9),
		school: z.string(),
		castingTime: z.string(),
		range: z.string(),
		components: z.array(z.string()),
		material: z.string(),
		duration: z.string(),
		concentration: z.boolean(),
		ritual: z.boolean(),
		classes: z.array(z.string()),
	})
	.partial()
	.strict();
export type SpellFields = z.infer<typeof SpellFields>;

export const ItemFields = CreateItemTemplateInput.pick({
	category: true,
	rarity: true,
	baseValue: true,
	weight: true,
	properties: true,
})
	.partial()
	.strict();
export type ItemFields = z.infer<typeof ItemFields>;

export const MonsterFields = StatBlockInput.extend({
	bonusActions: StatBlockInput.shape.actions,
	reactions: StatBlockInput.shape.actions,
	legendaryActions: StatBlockInput.shape.actions,
	damageVulnerabilities: StatBlockInput.shape.immunities,
	conditionImmunities: StatBlockInput.shape.immunities,
}).strict();
export type MonsterFields = z.infer<typeof MonsterFields>;

const entryBase = {
	key: ruleKey,
	name: ruleName,
	otherNames: z.array(ruleName).default([]),
	text: z.string(),
	contentHash: z.string().min(1),
};

export const RuleEntryInput = z.discriminatedUnion("kind", [
	z.object({
		...entryBase,
		kind: z.literal("spell"),
		fields: SpellFields.default({}),
	}),
	z.object({
		...entryBase,
		kind: z.literal("monster"),
		fields: MonsterFields.default({}),
	}),
	z.object({
		...entryBase,
		kind: z.literal("item"),
		fields: ItemFields.default({}),
	}),
	z.object({
		...entryBase,
		kind: z.enum(RULE_ENTRY_KINDS).exclude(["spell", "monster", "item"]),
		fields: z.record(z.unknown()).default({}),
	}),
]);
export type RuleEntryInput = z.input<typeof RuleEntryInput>;
