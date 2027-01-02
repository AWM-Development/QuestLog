import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { entityService } from "@questlog/core/services/entity.service.js";
import { AppendEntityNoteInput } from "@questlog/shared";
import { APPEND_ENTITY_NOTE_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerAppendEntityNote(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"append_entity_note",
		{
			description: APPEND_ENTITY_NOTE_DESCRIPTION,
			inputSchema: AppendEntityNoteInput,
		},
		withToolErrors(async ({ campaignId, entityId, note, visibility }) => {
			const entity =
				visibility === "dm"
					? await entityService.appendToDmNotes(db, campaignId, entityId, note)
					: await entityService.appendToDescription(
							db,
							campaignId,
							entityId,
							note,
						);
			return {
				content: [{ type: "text", text: JSON.stringify(entity) }],
			};
		}),
	);
}
