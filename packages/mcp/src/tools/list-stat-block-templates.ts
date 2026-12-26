import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { statBlockTemplateService } from "@questlog/core/services/stat-block-template.service.js";
import { LIST_STAT_BLOCK_TEMPLATES_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerListStatBlockTemplates(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"list_stat_block_templates",
		{
			description: LIST_STAT_BLOCK_TEMPLATES_DESCRIPTION,
		},
		withToolErrors(async () => {
			const templates = await statBlockTemplateService.list(db);
			// html stays out: template bodies would fill the model's context.
			const summaries = templates.map(({ html: _html, ...summary }) => summary);
			return {
				content: [{ type: "text", text: JSON.stringify(summaries) }],
			};
		}),
	);
}
