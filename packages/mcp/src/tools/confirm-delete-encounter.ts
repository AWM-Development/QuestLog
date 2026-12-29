import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { encounterService } from "@questlog/core/services/encounter.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { ConfirmDeleteEncounterInput } from "@questlog/shared";
import { CONFIRM_DELETE_ENCOUNTER_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

interface DeleteEncounterPayload {
	campaignId: string;
	encounterId: string;
}

export function registerConfirmDeleteEncounter(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"confirm_delete_encounter",
		{
			description: CONFIRM_DELETE_ENCOUNTER_DESCRIPTION,
			inputSchema: ConfirmDeleteEncounterInput,
		},
		withToolErrors(async ({ token }) => {
			const result = await writeRequestService.confirm(
				db,
				token,
				"delete_encounter",
				async (tx, rawPayload) => {
					const { campaignId, encounterId } =
						rawPayload as DeleteEncounterPayload;
					return encounterService.delete(tx, campaignId, encounterId);
				},
			);

			return {
				content: [{ type: "text", text: JSON.stringify(result) }],
			};
		}),
	);
}
