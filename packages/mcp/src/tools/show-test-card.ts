import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildTestCardPage } from "../content/test-card-page.js";
import {
	TEST_CARD_DESCRIPTION,
	TEST_CARD_HTML,
	TEST_CARD_MONSTER,
	TEST_CARD_TEXT,
} from "../content/test-card.js";
import { withToolErrors } from "./errors.js";

const RESOURCE_URI = "ui://questlog/test-card.html";
// Written out here and below instead of using the library's server helpers, so
// a server without the card loads nothing new.
const RESOURCE_MIME_TYPE = "text/html;profile=mcp-app";

export function registerShowTestCard(server: McpServer) {
	server.registerResource(
		"test-card",
		RESOURCE_URI,
		{ mimeType: RESOURCE_MIME_TYPE },
		async () => ({
			contents: [
				{
					uri: RESOURCE_URI,
					mimeType: RESOURCE_MIME_TYPE,
					text: buildTestCardPage(),
				},
			],
		}),
	);

	server.registerTool(
		"show_test_card",
		{
			description: TEST_CARD_DESCRIPTION,
			// The flat key is the older form, which some hosts still read.
			_meta: {
				ui: { resourceUri: RESOURCE_URI },
				"ui/resourceUri": RESOURCE_URI,
			},
		},
		withToolErrors(async () => ({
			content: [{ type: "text" as const, text: TEST_CARD_TEXT }],
			structuredContent: { ...TEST_CARD_MONSTER, text: TEST_CARD_TEXT },
			_meta: { statBlockHtml: TEST_CARD_HTML },
		})),
	);
}
