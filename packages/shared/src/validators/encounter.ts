import { z } from "zod";

/** Largest count one roster member may have. */
export const ENCOUNTER_MEMBER_MAX_COUNT = 1000;

/** Shape the creature-extraction model output must satisfy (`generate_encounter`). */
export const EncounterCreatureExtraction = z.object({
	creatures: z.array(
		z.object({
			creatureName: z.string().trim().min(1, "creature name is blank"),
			count: z
				.number()
				.int("count must be a whole number")
				.min(1, "count must be at least 1"),
		}),
	),
});
export type EncounterCreatureExtraction = z.infer<
	typeof EncounterCreatureExtraction
>;

const EncounterMemberInput = z.object({
	entityId: z.string().uuid(),
	count: z.number().int().min(1).max(ENCOUNTER_MEMBER_MAX_COUNT).optional(),
});

export const SaveEncounterInput = z.object({
	campaignId: z.string().uuid(),
	name: z.string().min(1).max(200),
	notes: z.string().max(2000).optional(),
	members: z.array(EncounterMemberInput).max(100),
});
export type SaveEncounterInput = z.infer<typeof SaveEncounterInput>;

export const ListEncountersInput = z.object({
	campaignId: z.string().uuid(),
});
export type ListEncountersInput = z.infer<typeof ListEncountersInput>;

export const GetEncounterInput = z.object({
	campaignId: z.string().uuid(),
	encounterId: z.string().uuid(),
});
export type GetEncounterInput = z.infer<typeof GetEncounterInput>;

export const GenerateEncounterInput = z.object({
	campaignId: z.string().uuid(),
	name: z.string().min(1).max(200),
	description: z.string().min(1).max(5000),
	notes: z.string().max(2000).optional(),
});
export type GenerateEncounterInput = z.infer<typeof GenerateEncounterInput>;

export const ConfirmGenerateEncounterInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmGenerateEncounterInput = z.infer<
	typeof ConfirmGenerateEncounterInput
>;
