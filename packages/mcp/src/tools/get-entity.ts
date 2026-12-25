import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { inventoryService } from "@questlog/core/services/inventory.service.js";
import { GetEntityInput } from "@questlog/shared";
import { GET_ENTITY_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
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
			inputSchema: GetEntityInput,
		},
		withToolErrors(async (input) => {
			const { campaignId, entityId, name, includeArchived } = input;
			const entity = entityId
				? await entityService.getById(db, campaignId, entityId)
				: await entityService.getByName(
						db,
						campaignId,
						name as string,
						includeArchived,
						input.parentEntityId,
					);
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
				content: [
					{
						type: "text",
						text: JSON.stringify({
							...entity,
							items,
							...(linkedEntity
								? { linkedEntity: summarize(linkedEntity) }
								: {}),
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
