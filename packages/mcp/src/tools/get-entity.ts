import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { inventoryService } from "@questlog/core/services/inventory.service.js";
import { statBlockRenderService } from "@questlog/core/services/stat-block-render.service.js";
import { GetEntityFields, GetEntityInput } from "@questlog/shared";
import { GET_ENTITY_DESCRIPTION } from "../content/tool-descriptions.js";
import { parseToolInput, withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

const summarize = ({
	id,
	name,
	type,
}: { id: string; name: string; type: string }) => ({ id, name, type });

export function registerGetEntity(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"get_entity",
		{
			description: GET_ENTITY_DESCRIPTION,
			inputSchema: GetEntityFields,
		},
		withToolErrors(async (args) => {
			const input = parseToolInput(GetEntityInput, args);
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
			const statBlock = await statBlockRenderService.renderForEntity(
				db,
				campaignId,
				entity,
			);
			const children = await entityService.list(
				db,
				campaignId,
				undefined,
				includeArchived,
				{ parentEntityId: entity.id },
			);
			return {
				content: [
					{
						type: "text",
						text: JSON.stringify({
							...entity,
							items,
							...(byName
								? {
										match: {
											type: byName.match,
											score: byName.score,
											query: name,
										},
									}
								: {}),
							...(linkedEntity
								? { linkedEntity: summarize(linkedEntity) }
								: {}),
							...(statBlock ? { statBlock } : {}),
							...(children.length > 0
								? { children: children.map(summarize) }
								: {}),
						}),
					},
				],
			};
		}),
	);
}
