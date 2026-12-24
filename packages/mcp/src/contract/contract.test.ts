import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { connectedClient, createMockFetch } from "../test-helpers.js";
import {
	REGENERATE_HINT,
	SNAPSHOT_URL,
	readSnapshot,
	serializeContract,
} from "./snapshot.js";

describe("MCP contract snapshot", () => {
	it("matches the tool list the server serves", async () => {
		const client = await connectedClient(createMockFetch([]));
		const { tools } = await client.listTools();
		const live = serializeContract(tools);

		if (process.env.UPDATE_MCP_CONTRACT) writeFileSync(SNAPSHOT_URL, live);

		expect(live, REGENERATE_HINT).toBe(readSnapshot());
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
