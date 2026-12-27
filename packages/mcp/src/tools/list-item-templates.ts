import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { itemTemplateService } from "@questlog/core/services/item-template.service.js";
import { LIST_ITEM_TEMPLATES_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerListItemTemplates(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"list_item_templates",
		{
			description: LIST_ITEM_TEMPLATES_DESCRIPTION,
		},
		withToolErrors(async () => {
			const templates = await itemTemplateService.list(db);
			return {
				content: [{ type: "text", text: JSON.stringify(templates) }],
			};
		}),
	);
}
