import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { itemTemplateService } from "@questlog/core/services/item-template.service.js";
import { CreateItemTemplateInput } from "@questlog/shared";
import { CREATE_ITEM_TEMPLATE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerCreateItemTemplate(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"create_item_template",
		{
			description: CREATE_ITEM_TEMPLATE_DESCRIPTION,
			inputSchema: CreateItemTemplateInput,
		},
		withToolErrors(async (input) => {
			const template = await itemTemplateService.create(db, input);
			return {
				content: [{ type: "text", text: JSON.stringify(template) }],
			};
		}),
	);
}
