import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { encounterService } from "@questlog/core/services/encounter.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { ConfirmUpdateEncounterInput } from "@questlog/shared";
import { CONFIRM_UPDATE_ENCOUNTER_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

interface UpdateEncounterPayload {
	campaignId: string;
	encounterId: string;
	after: {
		name?: string;
		notes?: string | null;
		members?: { entityId: string; count: number }[];
	};
}

export function registerConfirmUpdateEncounter(
	server: McpServer,
	{ db }: ToolDeps,
) {
	server.registerTool(
		"confirm_update_encounter",
		{
			description: CONFIRM_UPDATE_ENCOUNTER_DESCRIPTION,
			inputSchema: ConfirmUpdateEncounterInput,
		},
		withToolErrors(async ({ token }) => {
			const result = await writeRequestService.confirm(
				db,
				token,
				"update_encounter",
				async (tx, rawPayload) => {
					const { campaignId, encounterId, after } =
						rawPayload as UpdateEncounterPayload;
					return encounterService.update(tx, {
						campaignId,
						encounterId,
						...after,
					});
				},
			);

			return {
				content: [{ type: "text", text: JSON.stringify(result) }],
			};
		}),
	);
}
