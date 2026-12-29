import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { encounterService } from "@questlog/core/services/encounter.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { DeleteEncounterInput } from "@questlog/shared";
import { DELETE_ENCOUNTER_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerDeleteEncounter(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"delete_encounter",
		{
			description: DELETE_ENCOUNTER_DESCRIPTION,
			inputSchema: DeleteEncounterInput,
		},
		withToolErrors(async ({ campaignId, encounterId }) => {
			const existing = await encounterService.getById(
				db,
				campaignId,
				encounterId,
			);

			const payload = {
				campaignId,
				encounterId,
				name: existing.name,
				notes: existing.notes,
				members: existing.members.map(({ entityId, name, count }) => ({
					entityId,
					name,
					count,
				})),
			};
			const { token } = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "delete_encounter",
				payload,
			});

			return {
				content: [
					{ type: "text", text: JSON.stringify({ token, preview: payload }) },
				],
			};
		}),
	);
}
