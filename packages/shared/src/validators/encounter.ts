import { z } from "zod";

/** Largest count one roster member may have. */
export const ENCOUNTER_MEMBER_MAX_COUNT = 1000;

/** Largest number of roster members one encounter may have. */
export const ENCOUNTER_MAX_MEMBERS = 100;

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
	members: z.array(EncounterMemberInput).max(ENCOUNTER_MAX_MEMBERS),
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

// `*Fields` is what the MCP tool publishes, the refined `*Input` what its
// handler enforces (T-240).
export const UpdateEncounterFields = z.object({
	campaignId: z.string().uuid(),
	encounterId: z.string().uuid(),
	name: SaveEncounterInput.shape.name.optional(),
	// null clears the notes, omitted leaves them unchanged.
	notes: SaveEncounterInput.shape.notes.unwrap().nullable().optional(),
	// Replaces the whole roster.
	members: SaveEncounterInput.shape.members.optional(),
});

export const UpdateEncounterInput = UpdateEncounterFields.refine(
	(input) =>
		input.name !== undefined ||
		input.notes !== undefined ||
		input.members !== undefined,
	{ message: "At least one of name, notes, or members must be provided" },
);
export type UpdateEncounterInput = z.infer<typeof UpdateEncounterInput>;

export const ConfirmUpdateEncounterInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmUpdateEncounterInput = z.infer<
	typeof ConfirmUpdateEncounterInput
>;

export const DeleteEncounterInput = z.object({
	campaignId: z.string().uuid(),
	encounterId: z.string().uuid(),
});
export type DeleteEncounterInput = z.infer<typeof DeleteEncounterInput>;

export const ConfirmDeleteEncounterInput = z.object({
	token: z.string().uuid(),
});
export type ConfirmDeleteEncounterInput = z.infer<
	typeof ConfirmDeleteEncounterInput
>;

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
