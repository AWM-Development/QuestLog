import type { GetEntityInput } from "@questlog/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { sessionEntities, sessions } from "../db/schema/index.js";
import { AmbiguousEntityError } from "../lib/errors.js";
import { entityService } from "./entity.service.js";
import { inventoryService } from "./inventory.service.js";

const summarize = ({
	id,
	name,
	type,
}: { id: string; name: string; type: string }) => ({ id, name, type });

/** One entity as `get_entity` and the website both show it. */
export const entityDetailService = {
	async get(db: Database, input: GetEntityInput) {
		const { campaignId, entityId, name, includeArchived } = input;
		const byName = entityId
			? null
			: await entityService.getByNameWithMatch(
					db,
					campaignId,
					name as string,
					includeArchived,
					input.parentEntityId,
					input.exact,
				);
		const entity =
			byName?.entity ??
			(await entityService.getById(db, campaignId, entityId as string));
		// Any entity type can carry loot, not just "pc" (T-144, M-INVENTORY.3).
		const { items } = await inventoryService.listInventory(db, {
			campaignId,
			ownerEntityId: entity.id,
		});
		// linkedEntity is a lightweight summary lookup, not the full entity
		// (T-171) — omitted entirely when unlinked, rather than null-valued, so
		// the common no-link case's JSON shape is unchanged from before.
		const linkedEntity = entity.linkedEntityId
			? await entityService.getById(db, campaignId, entity.linkedEntityId)
			: null;
		const children = await entityService.list(
			db,
			campaignId,
			undefined,
			includeArchived,
			{ parentEntityId: entity.id },
		);
		return {
			...entity,
			items,
			...(byName
				? {
						match: { type: byName.match, score: byName.score, query: name },
					}
				: {}),
			...(linkedEntity ? { linkedEntity: summarize(linkedEntity) } : {}),
			...(children.length > 0 ? { children: children.map(summarize) } : {}),
		};
	},

	/** `get`, with a tied name as an answer instead of an error. */
	async findByName(db: Database, input: GetEntityInput) {
		try {
			const entity = await entityDetailService.get(db, input);
			return { status: "found" as const, entity };
		} catch (error) {
			if (!(error instanceof AmbiguousEntityError)) throw error;
			return { status: "ambiguous" as const, candidates: error.candidates };
		}
	},

	/** Sessions with a confirmed link to the entity, newest first. */
	async listSessions(
		db: Database,
		{ campaignId, entityId }: { campaignId: string; entityId: string },
	) {
		await entityService.getById(db, campaignId, entityId);
		return db
			.select({
				id: sessions.id,
				sessionNumber: sessions.sessionNumber,
				title: sessions.title,
				date: sessions.date,
				summary: sessions.summary,
				status: sessions.status,
			})
			.from(sessions)
			.where(
				and(
					eq(sessions.campaignId, campaignId),
					sql`exists (select 1 from ${sessionEntities} where ${sessionEntities.sessionId} = ${sessions.id} and ${sessionEntities.entityId} = ${entityId} and ${sessionEntities.matchType} = 'confirmed')`,
				),
			)
			.orderBy(desc(sessions.sessionNumber), desc(sessions.date));
	},
};
