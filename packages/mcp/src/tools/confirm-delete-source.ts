import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { sourceService } from "@questlog/core/services/source.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { ConfirmDeleteSourceInput } from "@questlog/shared";
import { CONFIRM_DELETE_SOURCE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

interface DeleteSourcePayload {
	campaignId: string;
	sourceId: string;
	correctionIds: string[];
}

export function registerConfirmDeleteSource(
	server: McpServer,
	{ db, storage }: ToolDeps,
) {
	server.registerTool(
		"confirm_delete_source",
		{
			description: CONFIRM_DELETE_SOURCE_DESCRIPTION,
			inputSchema: ConfirmDeleteSourceInput,
		},
		withToolErrors(async ({ token }) => {
			// Held outside the confirm callback: the file goes only after commit,
			// and its key is neither returned nor recorded.
			let storageKey: string | null = null;
			const result = await writeRequestService.confirm(
				db,
				token,
				"delete_source",
				async (tx, rawPayload) => {
					const { campaignId, sourceId, correctionIds } =
						rawPayload as DeleteSourcePayload;
					const { storageKey: key, ...deleted } = await sourceService.delete(
						tx,
						{
							campaignId,
							id: sourceId,
							expectedCorrectionIds: correctionIds,
						},
					);
					storageKey = key;
					return deleted;
				},
			);

			if (storageKey) {
				try {
					await storage.deleteFile(storageKey);
				} catch (err) {
					console.error(
						"confirm_delete_source: could not remove the file",
						err,
					);
				}
			}

			return {
				content: [{ type: "text", text: JSON.stringify(result) }],
			};
		}),
	);
}
