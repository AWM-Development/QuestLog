import { entityDetailService } from "@questlog/core/services/entity-detail.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import {
	EntityCreateInput,
	EntityDetectSpansInput,
	GetEntityFields,
	ListEntitiesInput,
} from "@questlog/shared";
import { z } from "zod";
import { procedure, router, withErrorHandling } from "../trpc.js";

const GetByIdInput = GetEntityFields.pick({
	campaignId: true,
	entityId: true,
	includeArchived: true,
}).required({ entityId: true });
const GetByNameInput = GetEntityFields.omit({ entityId: true }).required({
	name: true,
});
const SessionsInput = GetEntityFields.pick({
	campaignId: true,
	entityId: true,
}).required({ entityId: true });

export const entityRouter = router({
	list: procedure
		.input(ListEntitiesInput)
		.query(({ ctx, input }) =>
			withErrorHandling(() =>
				entityService.list(
					ctx.db,
					input.campaignId,
					input.type,
					input.includeArchived,
					{ parentEntityId: input.parentEntityId },
				),
			),
		),

	getById: procedure
		.input(GetByIdInput)
		.query(({ ctx, input }) =>
			withErrorHandling(() => entityDetailService.get(ctx.db, input)),
		),

	getByName: procedure
		.input(GetByNameInput)
		.query(({ ctx, input }) =>
			withErrorHandling(() => entityDetailService.findByName(ctx.db, input)),
		),

	sessions: procedure
		.input(SessionsInput)
		.query(({ ctx, input }) =>
			withErrorHandling(() => entityDetailService.listSessions(ctx.db, input)),
		),

	detectSpans: procedure.input(EntityDetectSpansInput).query(({ ctx, input }) =>
		withErrorHandling(() =>
			entityService.detectSpans(ctx.db, {
				campaignId: input.campaignId,
				text: input.text,
				dismissedEntityTexts: input.dismissedEntityTexts,
			}),
		),
	),

	create: procedure.input(EntityCreateInput).mutation(({ ctx, input }) =>
		withErrorHandling(() =>
			entityService.create(ctx.db, {
				campaignId: input.campaignId,
				name: input.name,
				type: input.type,
				description: input.description,
			}),
		),
	),

	countByCampaign: procedure
		.input(z.object({ campaignId: z.string().uuid() }))
		.query(({ ctx, input }) =>
			withErrorHandling(() =>
				entityService.countByCampaign(ctx.db, input.campaignId),
			),
		),
});
