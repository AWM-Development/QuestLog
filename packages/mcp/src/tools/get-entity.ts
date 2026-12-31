import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { entityDetailService } from "@questlog/core/services/entity-detail.service.js";
import { statBlockRenderService } from "@questlog/core/services/stat-block-render.service.js";
import { GetEntityFields, GetEntityInput } from "@questlog/shared";
import { GET_ENTITY_DESCRIPTION } from "../content/tool-descriptions.js";
import { parseToolInput, withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerGetEntity(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"get_entity",
		{
			description: GET_ENTITY_DESCRIPTION,
			inputSchema: GetEntityFields,
		},
		withToolErrors(async (args) => {
			const input = parseToolInput(GetEntityInput, args);
			const entity = await entityDetailService.get(db, input);
			const statBlock = await statBlockRenderService.renderForEntity(
				db,
				input.campaignId,
				entity,
			);
			return {
				content: [
					{
						type: "text",
						text: JSON.stringify({
							...entity,
							...(statBlock ? { statBlock } : {}),
						}),
					},
				],
			};
		}),
	);
}
