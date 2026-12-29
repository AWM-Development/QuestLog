import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { encounterService } from "@questlog/core/services/encounter.service.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { UpdateEncounterFields, UpdateEncounterInput } from "@questlog/shared";
import { UPDATE_ENCOUNTER_DESCRIPTION } from "../content/tool-descriptions.js";
import { parseToolInput, withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

/** A roster as the edit and delete previews show it. */
export function rosterPreview(
	members: { entityId: string; name: string; count: number }[],
) {
	return members.map(({ entityId, name, count }) => ({
		entityId,
		name,
		count,
	}));
}

export function registerUpdateEncounter(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"update_encounter",
		{
			description: UPDATE_ENCOUNTER_DESCRIPTION,
			inputSchema: UpdateEncounterFields,
		},
		withToolErrors(async (input) => {
			const { campaignId, encounterId, name, notes, members } = parseToolInput(
				UpdateEncounterInput,
				input,
			);
			const existing = await encounterService.getById(
				db,
				campaignId,
				encounterId,
			);

			const before: Record<string, unknown> = {};
			const after: Record<string, unknown> = {};
			if (name !== undefined) {
				before.name = existing.name;
				after.name = name;
			}
			if (notes !== undefined) {
				before.notes = existing.notes;
				after.notes = notes;
			}
			if (members !== undefined) {
				before.members = rosterPreview(existing.members);
				after.members = await Promise.all(
					members.map(async ({ entityId, count = 1 }) => {
						const entity = await entityService.getById(
							db,
							campaignId,
							entityId,
						);
						return { entityId, name: entity.name, count };
					}),
				);
			}

			const payload = { campaignId, encounterId, before, after };
			const { token } = await writeRequestService.createPreview(db, {
				campaignId,
				toolName: "update_encounter",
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
