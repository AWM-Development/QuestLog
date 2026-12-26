import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { statBlockTemplateService } from "@questlog/core/services/stat-block-template.service.js";
import { CreateStatBlockTemplateInput } from "@questlog/shared";
import { CREATE_STAT_BLOCK_TEMPLATE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerCreateStatBlockTemplate(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"create_stat_block_template",
		{
			description: CREATE_STAT_BLOCK_TEMPLATE_DESCRIPTION,
			inputSchema: CreateStatBlockTemplateInput,
		},
		withToolErrors(async (input) => {
			const { html: _html, ...template } =
				await statBlockTemplateService.create(db, input);
			return {
				content: [{ type: "text", text: JSON.stringify(template) }],
			};
		}),
	);
}
