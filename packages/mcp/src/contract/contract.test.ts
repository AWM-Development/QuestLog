import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMcpServer } from "../server.js";
import { connectedClient, createMockFetch } from "../test-helpers.js";
import {
	REGENERATE_HINT,
	SNAPSHOT_URL,
	readSnapshot,
	serializeContract,
} from "./snapshot.js";

const TOOLS_WITHOUT_INPUT = [
	"help",
	"list_campaigns",
	"list_item_templates",
	"list_stat_block_templates",
];

describe("MCP contract snapshot", () => {
	it("matches the tool list the server serves", async () => {
		const client = await connectedClient(createMockFetch([]));
		const { tools } = await client.listTools();
		const live = serializeContract(tools);

		if (process.env.UPDATE_MCP_CONTRACT) writeFileSync(SNAPSHOT_URL, live);

		expect(live, REGENERATE_HINT).toBe(readSnapshot());
	});

	// The SDK publishes `properties: {}` for any schema that isn't a plain
	// Zod object, such as one ending in `.refine()`.
	it("publishes the input properties of every tool that takes input", async () => {
		const client = await connectedClient(createMockFetch([]));
		const { tools } = await client.listTools();

		const empty = tools
			.filter(
				({ inputSchema }) =>
					Object.keys(inputSchema.properties ?? {}).length === 0,
			)
			.map(({ name }) => name)
			.sort();

		expect(empty).toEqual(TOOLS_WITHOUT_INPUT);
	});

	// The must-approve guard lets a PR add to the list on the strength of this
	// test. A published schema can't show it, so ask the server itself.
	it("lists only tools that really take no input", () => {
		const server = createMcpServer(
			{} as Parameters<typeof createMcpServer>[0],
		) as unknown as {
			_registeredTools: Record<string, { inputSchema?: unknown }>;
		};

		const withSchema = TOOLS_WITHOUT_INPUT.filter((name) => {
			const tool = server._registeredTools[name];
			return tool === undefined || tool.inputSchema !== undefined;
		});

		expect(withSchema).toEqual([]);
	});
});

describe("serializeContract", () => {
	it("sorts tools and keys and keeps only the contract fields", () => {
		const serialized = serializeContract([
			{ name: "b", inputSchema: { type: "object", required: ["y", "x"] } },
			{
				name: "a",
				description: "d",
				inputSchema: { type: "object", properties: {} },
				outputSchema: { type: "object" },
				annotations: { readOnlyHint: true },
			} as never,
		]);

		expect(JSON.parse(serialized)).toEqual([
			{
				name: "a",
				description: "d",
				inputSchema: { properties: {}, type: "object" },
				outputSchema: { type: "object" },
			},
			{ name: "b", inputSchema: { required: ["x", "y"], type: "object" } },
		]);
		expect(serialized.indexOf('"properties"')).toBeLessThan(
			serialized.indexOf('"type"'),
		);
		expect(serialized.endsWith("\n")).toBe(true);
	});
});
