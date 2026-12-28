import { describe, expect, it } from "vitest";
import { buildTestCardPage } from "../content/test-card-page.js";
import { connectedClient, createMockFetch } from "../test-helpers.js";

const MIME_TYPE = "text/html;profile=mcp-app";

function client(testCard?: boolean) {
	return connectedClient(createMockFetch([]), undefined, { testCard });
}

async function listedTool(connected: Awaited<ReturnType<typeof client>>) {
	const { tools } = await connected.listTools();
	return tools.find((tool) => tool.name === "show_test_card");
}

describe("show_test_card with the option on", () => {
	it("is listed with the address of its page, under both keys", async () => {
		const tool = await listedTool(await client(true));

		const resourceUri = "ui://questlog/test-card.html";
		expect(tool?._meta).toEqual({
			ui: { resourceUri },
			"ui/resourceUri": resourceUri,
		});
	});

	it("reads back the page with the MCP Apps media type", async () => {
		const connected = await client(true);
		const tool = await listedTool(connected);
		const uri = (tool?._meta?.ui as { resourceUri: string }).resourceUri;

		const { resources } = await connected.listResources();
		expect(resources).toContainEqual(
			expect.objectContaining({ uri, mimeType: MIME_TYPE }),
		);

		const { contents } = await connected.readResource({ uri });
		expect(contents).toEqual([
			{ uri, mimeType: MIME_TYPE, text: buildTestCardPage() },
		]);
	});

	it("answers with readable text, made-up monster fields and a finished stat block", async () => {
		const connected = await client(true);

		const result = await connected.callTool({ name: "show_test_card" });

		const content = result.content as Array<{ type: string; text: string }>;
		const text = content[0]?.text ?? "";
		expect(text).toContain("made-up");
		expect(result.structuredContent).toMatchObject({
			name: expect.any(String),
			armorClass: expect.any(Number),
			hitPoints: expect.any(Number),
			text,
		});
		const html = (result._meta as { statBlockHtml: string }).statBlockHtml;
		expect(html).toContain("<table");
		expect(html).not.toMatch(/\b(src|href)\s*=|url\(|@import/i);
	});
});

describe("show_test_card with the option off", () => {
	it.each([undefined, false])(
		"lists neither the tool nor the page (testCard: %s)",
		async (testCard) => {
			const connected = await client(testCard);

			expect(await listedTool(connected)).toBeUndefined();
			// No resource is registered at all, so the server offers none.
			expect(connected.getServerCapabilities()?.resources).toBeUndefined();
		},
	);
});

describe("the built test card page", () => {
	const page = buildTestCardPage();
	const scripts = [...page.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)];
	const script = scripts[0]?.[0] ?? "";
	const markup = page.replace(script, "");

	it("has one inline module script holding the whole library", () => {
		expect(scripts).toHaveLength(1);
		expect(script).toMatch(/^<script type="module">/);
		expect(script.length).toBeGreaterThan(300_000);
		expect(script).not.toMatch(/\bexport\s*\{/);
		expect(markup).not.toMatch(/<script/i);
	});

	it("loads nothing from another address", () => {
		expect(markup).not.toMatch(/\b(src|href|srcset)\s*=|url\(|@import/i);
		// Inside the script, schema names like https://json-schema.org/… are text,
		// so only the forms that fetch count.
		const loads = [
			/\b(src|href|srcset)\s*=\s*\\?["'`]?\s*(https?:)?\/\//i,
			// `new URL(…)` only parses an address; CSS `url(…)` fetches it.
			/(?<!new )\burl\(\s*\\?["'`]?\s*(https?:)?\/\//i,
			/@import\s*(url\()?\s*\\?["'`]/i,
			/\bimport\s*\(\s*["'`]/,
			/\b(import|from)\s*["'`](https?:)?\/\//,
		];
		for (const load of loads) expect(script).not.toMatch(load);
	});
});
