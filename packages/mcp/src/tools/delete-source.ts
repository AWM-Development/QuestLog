import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { sourceService } from "@questlog/core/services/source.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { DeleteSourceInput } from "@questlog/shared";
import { DELETE_SOURCE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerDeleteSource(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"delete_source",
		{
			description: DELETE_SOURCE_DESCRIPTION,
			inputSchema: DeleteSourceInput,
		},
		withToolErrors(async ({ campaignId, sourceId }) => {
			const preview = await sourceService.previewDelete(db, {
				campaignId,
				id: sourceId,
			});
			const { token } = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "delete_source",
				payload: {
					campaignId,
					sourceId,
					correctionIds: preview.corrections.map((c) => c.id),
				},
			});

			return {
				content: [{ type: "text", text: JSON.stringify({ token, preview }) }],
			};
		}),
	);
}
