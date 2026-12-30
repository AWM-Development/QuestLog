import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { chunkText } from "@questlog/core/services/chunking.service.js";
import { detectorRegistry } from "@questlog/core/services/detector-registry.service.js";
import { extractExcerpt } from "@questlog/core/services/entity.service.js";
import { writeRequestService } from "@questlog/core/services/write-request.service.js";
import { LogSessionInput } from "@questlog/shared";
import { LOG_SESSION_DESCRIPTION } from "../content/tool-descriptions.js";
import { withToolErrors } from "./errors.js";
import type { ToolDeps } from "./types.js";

export function registerLogSession(server: McpServer, { db }: ToolDeps) {
	server.registerTool(
		"log_session",
		{
			description: LOG_SESSION_DESCRIPTION,
			inputSchema: LogSessionInput,
		},
		withToolErrors(
			async ({
				campaignId,
				content,
				title,
				summary,
				tags,
				sessionNumber,
				date,
			}) => {
				const spans = await detectorRegistry.detect(db, "entity", {
					campaignId,
					text: content,
				});
				const confirmed = spans.filter(
					(span) => span.matchType === "confirmed",
				);

				// Anchor the preview's chunk count/excerpt to a placeholder — the
				// real session id (and its chunk rows) only exist after confirm.
				const chunkPreviewChunks = chunkText(content, {
					sessionId: "preview",
					campaignId,
				});

				// Keyed by entity and excerpt: a sentence that names an entity
				// twice is still written to it once.
				const consolidations = new Map(
					confirmed.map((span) => {
						const appendedNote = extractExcerpt(content, {
							startIndex: span.startIndex,
							endIndex: span.endIndex,
						});
						return [
							JSON.stringify([span.entityId, appendedNote]),
							{
								entityId: span.entityId,
								appendedNote,
								attribution: {
									sessionId: null as string | null,
									sessionNumber: sessionNumber ?? null,
								},
							},
						];
					}),
				);
				const entityConsolidation = [...consolidations.values()];

				const payload = {
					campaignId,
					session: {
						title,
						content,
						summary,
						tags,
						sessionNumber,
						date: date?.toISOString(),
					},
					entityLinks: {
						confirmed,
						ambiguous: spans.filter((span) => span.matchType === "ambiguous"),
					},
					chunkPreview: {
						count: chunkPreviewChunks.length,
						firstChunkExcerpt: chunkPreviewChunks[0]?.content ?? "",
					},
					entityConsolidation,
				};

				const { token } = await writeRequestService.createPreview(db, {
					campaignId,
					toolName: "log_session",
					payload,
				});

				return {
					content: [
						{ type: "text", text: JSON.stringify({ token, preview: payload }) },
					],
				};
			},
		),
	);
}
