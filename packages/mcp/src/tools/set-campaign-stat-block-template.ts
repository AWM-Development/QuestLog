import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { campaignService } from "@questlog/core/services/campaign.service.js";
import { SetCampaignStatBlockTemplateInput } from "@questlog/shared";
import { SET_CAMPAIGN_STAT_BLOCK_TEMPLATE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerSetCampaignStatBlockTemplate(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"set_campaign_stat_block_template",
		{
			description: SET_CAMPAIGN_STAT_BLOCK_TEMPLATE_DESCRIPTION,
			inputSchema: SetCampaignStatBlockTemplateInput,
		},
		withToolErrors(async (input) => {
			const campaign = await campaignService.setStatBlockTemplate(
				db,
				input.campaignId,
				input.templateId,
			);
			return {
				content: [{ type: "text", text: JSON.stringify(campaign) }],
			};
		}),
	);
}
