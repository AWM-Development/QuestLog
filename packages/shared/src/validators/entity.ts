import { z } from "zod";
import { ENTITY_TYPES } from "../constants/index.js";

export const EntityDetectSpansInput = z.object({
	campaignId: z.string().uuid(),
	text: z.string(),
	dismissedEntityTexts: z.array(z.string()).optional(),
});
export type EntityDetectSpansInput = z.infer<typeof EntityDetectSpansInput>;

const MAX_STAT_ENTRIES = 50;

const statName = z.string().min(1).max(200);
const statNumber = z.number().int().min(0);

/** A name-keyed map such as speed or skills, capped like the lists. */
const statMap = (value: z.ZodNumber) =>
	z
		.record(statName, value)
		.refine((map) => Object.keys(map).length <= MAX_STAT_ENTRIES, {
			message: `At most ${MAX_STAT_ENTRIES} entries`,
		});
const statList = <T extends z.ZodTypeAny>(item: T) =>
	z.array(item).max(MAX_STAT_ENTRIES);
const statBlockEntry = z.object({
	name: statName,
	description: z.string().max(2000),
});

/** Monster stat-block inputs (T-175), accepted on any entity type. */
const statBlockFields = {
	armorClass: statNumber.optional(),
	hitPoints: statNumber.optional(),
	speed: statMap(statNumber).optional(),
	strength: statNumber.optional(),
	dexterity: statNumber.optional(),
	constitution: statNumber.optional(),
	intelligence: statNumber.optional(),
	wisdom: statNumber.optional(),
	charisma: statNumber.optional(),
	challengeRating: z.number().min(0).optional(),
	xp: statNumber.optional(),
	traits: statList(statBlockEntry).optional(),
	actions: statList(statBlockEntry).optional(),
	// Bonuses, so these two may be negative.
	saves: statMap(z.number().int()).optional(),
	skills: statMap(z.number().int()).optional(),
	resistances: statList(statName).optional(),
	immunities: statList(statName).optional(),
	senses: statList(statName).optional(),
	languages: statList(statName).optional(),
};
export const StatBlockInput = z.object(statBlockFields);
export type StatBlockInput = z.infer<typeof StatBlockInput>;
export const STAT_BLOCK_FIELD_NAMES = StatBlockInput.keyof().options;

export const EntityCreateInput = z.object({
	campaignId: z.string().uuid(),
	name: z.string().min(1).max(200),
	type: z.enum(ENTITY_TYPES),
	description: z.string().max(2000).optional(),
	dmNotes: z.string().max(2000).optional(),
	// Links this entity to an existing one (in the same campaign) at creation
	// time, symmetrically — see entity.service.ts (T-171, G-036).
	linkedEntityId: z.string().uuid().optional(),
	parentEntityId: z.string().uuid().optional(),
	...statBlockFields,
});
export type EntityCreateInput = z.infer<typeof EntityCreateInput>;

export const ListEntitiesInput = z.object({
	campaignId: z.string().uuid(),
	type: z.enum(ENTITY_TYPES).optional(),
	includeArchived: z.boolean().optional(),
	parentEntityId: z.string().uuid().optional(),
});
export type ListEntitiesInput = z.infer<typeof ListEntitiesInput>;

export const AppendEntityNoteInput = z.object({
	campaignId: z.string().uuid(),
	entityId: z.string().uuid(),
	note: z.string().min(1).max(2000),
	// Omitted or "party" preserves today's exact behavior (appends to
	// description); "dm" appends to dmNotes instead (T-161, G-032).
	visibility: z.enum(["party", "dm"]).optional(),
});
export type AppendEntityNoteInput = z.infer<typeof AppendEntityNoteInput>;

// Each `*Fields` object is what an MCP tool publishes, and the refined
// `*Input` built on it is what the handler enforces (T-240).
export const EntityUpdateFields = z.object({
	campaignId: z.string().uuid(),
	entityId: z.string().uuid(),
	name: z.string().min(1).max(200).optional(),
	type: z.enum(ENTITY_TYPES).optional(),
	description: z.string().max(2000).optional(),
	dmNotes: z.string().max(2000).optional(),
	// null explicitly clears the link, undefined/omitted leaves it unchanged
	// (T-171, G-036) — same optional-vs-explicit-null convention as the rest
	// of this input.
	linkedEntityId: z.string().uuid().nullable().optional(),
	parentEntityId: z.string().uuid().nullable().optional(),
	...statBlockFields,
});

export const EntityUpdateInput = EntityUpdateFields.refine(
	(input) =>
		input.name !== undefined ||
		input.type !== undefined ||
		input.description !== undefined ||
		input.dmNotes !== undefined ||
		input.linkedEntityId !== undefined ||
		input.parentEntityId !== undefined ||
		STAT_BLOCK_FIELD_NAMES.some((field) => input[field] !== undefined),
	{
		message:
			"At least one of name, type, description, dmNotes, linkedEntityId, parentEntityId, or a stat-block field must be provided",
	},
);
export type EntityUpdateInput = z.infer<typeof EntityUpdateInput>;

export const ConfirmUpdateEntityInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmUpdateEntityInput = z.infer<typeof ConfirmUpdateEntityInput>;

export const ArchiveEntityInput = z.object({
	campaignId: z.string().uuid(),
	entityId: z.string().uuid(),
});
export type ArchiveEntityInput = z.infer<typeof ArchiveEntityInput>;

export const ConfirmArchiveEntityInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmArchiveEntityInput = z.infer<
	typeof ConfirmArchiveEntityInput
>;

export const UnarchiveEntityInput = z.object({
	campaignId: z.string().uuid(),
	entityId: z.string().uuid(),
});
export type UnarchiveEntityInput = z.infer<typeof UnarchiveEntityInput>;

export const ConfirmUnarchiveEntityInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmUnarchiveEntityInput = z.infer<
	typeof ConfirmUnarchiveEntityInput
>;

export const GetEntityFields = z.object({
	campaignId: z.string().uuid(),
	entityId: z.string().uuid().optional(),
	name: z.string().min(1).optional(),
	includeArchived: z.boolean().optional(),
	parentEntityId: z.string().uuid().optional(),
	exact: z.boolean().optional(),
});

export const GetEntityInput = GetEntityFields.refine(
	(input) => Boolean(input.entityId) !== Boolean(input.name),
	{ message: "Exactly one of entityId or name must be provided" },
)
	.refine((input) => !(input.entityId && input.parentEntityId), {
		message: "parentEntityId is only valid with name",
	})
	.refine((input) => !(input.entityId && input.exact !== undefined), {
		message: "exact is only valid with name",
	});
export type GetEntityInput = z.infer<typeof GetEntityInput>;
