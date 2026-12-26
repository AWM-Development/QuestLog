import { z } from "zod";

export const CreateStatBlockTemplateInput = z.object({
	name: z.string().min(1).max(200),
	html: z.string().min(1).max(100_000),
});
export type CreateStatBlockTemplateInput = z.infer<
	typeof CreateStatBlockTemplateInput
>;

// templateId is required: null states that the campaign's choice is cleared.
export const SetCampaignStatBlockTemplateInput = z.object({
	campaignId: z.string().uuid(),
	templateId: z.string().uuid().nullable(),
});
export type SetCampaignStatBlockTemplateInput = z.infer<
	typeof SetCampaignStatBlockTemplateInput
>;
