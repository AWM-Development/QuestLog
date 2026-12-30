import { z } from "zod";
import { ENTITY_TYPES } from "../constants/index.js";
import { CampaignCreateInput } from "./campaign.js";

export const QueryLoreInput = z.object({
	campaignId: z.string().uuid(),
	query: z.string().min(1).max(2000),
	limit: z.number().int().min(1).max(50).optional(),
	sourceId: z.string().uuid().optional(),
});
export type QueryLoreInput = z.infer<typeof QueryLoreInput>;

export const PrepBriefInput = z.object({
	campaignId: z.string().uuid(),
	sessionCount: z.number().int().min(1).max(10).optional(),
});
export type PrepBriefInput = z.infer<typeof PrepBriefInput>;

export const IngestTextFields = z.object({
	campaignId: z.string().uuid().optional(),
	newCampaign: CampaignCreateInput.optional(),
	title: z.string().min(1).max(200),
	content: z.string().min(1),
	sourceId: z.string().uuid().optional(),
	final: z.boolean().optional(),
});

export const IngestTextInput = IngestTextFields.refine(
	(input) => Boolean(input.campaignId) !== Boolean(input.newCampaign),
	{ message: "Exactly one of campaignId or newCampaign must be provided" },
);
export type IngestTextInput = z.infer<typeof IngestTextInput>;

export const ConfirmIngestEntitiesInput = z.object({
	token: z.string().uuid(),
	candidateIndices: z.array(z.number().int().min(0)).optional(),
	// Keyed by candidate index (as a string — see IMPLEMENTATION_NOTES.md § G-021, T-119).
	entityTypeOverrides: z.record(z.string(), z.enum(ENTITY_TYPES)).optional(),
});
export type ConfirmIngestEntitiesInput = z.infer<
	typeof ConfirmIngestEntitiesInput
>;

export const GetSourceStatusInput = z.object({
	campaignId: z.string().uuid(),
	sourceId: z.string().uuid(),
});
export type GetSourceStatusInput = z.infer<typeof GetSourceStatusInput>;

export const CorrectLoreFields = z.object({
	campaignId: z.string().uuid(),
	correctionText: z.string().min(1),
	entityId: z.string().uuid().optional(),
	sourceId: z.string().uuid().optional(),
	chunkIds: z.array(z.string().uuid()).min(1).optional(),
});

export const CorrectLoreInput = CorrectLoreFields.refine(
	(input) => {
		const forms = [input.entityId, input.sourceId, input.chunkIds].filter(
			(value) => value !== undefined,
		);
		return forms.length === 1;
	},
	{
		message: "Exactly one of entityId, sourceId, or chunkIds must be provided",
	},
);
export type CorrectLoreInput = z.infer<typeof CorrectLoreInput>;

export const ConfirmCorrectLoreInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmCorrectLoreInput = z.infer<typeof ConfirmCorrectLoreInput>;

export const DeleteSourceInput = z.object({
	campaignId: z.string().uuid(),
	sourceId: z.string().uuid(),
});
export type DeleteSourceInput = z.infer<typeof DeleteSourceInput>;

export const ConfirmDeleteSourceInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmDeleteSourceInput = z.infer<typeof ConfirmDeleteSourceInput>;

export const GetChunkHistoryInput = z.object({
	campaignId: z.string().uuid(),
	chunkId: z.string().uuid(),
});
export type GetChunkHistoryInput = z.infer<typeof GetChunkHistoryInput>;

export const BorrowEntityInput = z.object({
	sourceCampaignId: z.string().uuid(),
	entityId: z.string().uuid(),
	destCampaignId: z.string().uuid(),
});
export type BorrowEntityInput = z.infer<typeof BorrowEntityInput>;

export const DetectContradictionsInput = z.object({
	campaignId: z.string().uuid(),
	// At most one of these narrows the scope to one source/session's text;
	// sourceId takes precedence if both are given. Omitting both runs
	// against the campaign's most recent source and session content.
	sourceId: z.string().uuid().optional(),
	sessionId: z.string().uuid().optional(),
});
export type DetectContradictionsInput = z.infer<
	typeof DetectContradictionsInput
>;

// Shared reference shape for the `encounter` tool's live combatants — also
// the standard tracking format Alex asked for, per G-037's resolution.
export const Combatant = z.object({
	name: z.string(),
	entityId: z.string().uuid().optional(),
	initiative: z.number(),
	hp: z.object({ current: z.number(), max: z.number() }),
	status: z.array(z.string()),
});
export type Combatant = z.infer<typeof Combatant>;

const RollInitiativeInput = z.object({
	action: z.literal("roll_initiative"),
	combatants: z.array(Combatant),
});

const ApplyHpDeltaInput = z.object({
	action: z.literal("apply_hp_delta"),
	current: z.number(),
	max: z.number(),
	delta: z.number(),
});

export const EncounterUtilityInput = z.discriminatedUnion("action", [
	RollInitiativeInput,
	ApplyHpDeltaInput,
]);
export type EncounterUtilityInput = z.infer<typeof EncounterUtilityInput>;

const rollShape = RollInitiativeInput.shape;
const hpShape = ApplyHpDeltaInput.shape;

export const EncounterUtilityFields = z.object({
	action: z.enum([rollShape.action.value, hpShape.action.value]),
	combatants: rollShape.combatants
		.optional()
		.describe("Required for roll_initiative."),
	current: hpShape.current
		.optional()
		.describe("Current HP. Required for apply_hp_delta."),
	max: hpShape.max
		.optional()
		.describe("Maximum HP. Required for apply_hp_delta."),
	delta: hpShape.delta
		.optional()
		.describe("HP change, negative for damage. Required for apply_hp_delta."),
});
