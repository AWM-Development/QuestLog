import { readFileSync } from "node:fs";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const SNAPSHOT_URL = new URL("./tools.snapshot.json", import.meta.url);

export const REGENERATE_HINT =
	"The MCP tool list differs from packages/mcp/src/contract/tools.snapshot.json. If the change is intended, run `pnpm --filter @questlog/mcp contract:update` and commit the result.";

export function readSnapshot(): string {
	return readFileSync(SNAPSHOT_URL, "utf-8");
}

/** `required` is a set; its order must not show up as a change. */
function sorted(value: unknown, key?: string): unknown {
	if (Array.isArray(value)) {
		const items = value.map((item) => sorted(item));
		return key === "required" ? items.sort() : items;
	}
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(
		Object.entries(value)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([k, v]) => [k, sorted(v, k)]),
	);
}

/** The snapshot file's content for a `tools/list` result, over any transport. */
export function serializeContract(tools: Tool[]): string {
	const contract = [...tools]
		.sort((a, b) => (a.name < b.name ? -1 : 1))
		.map(({ name, description, inputSchema, outputSchema }) => ({
			name,
			description,
			inputSchema: sorted(inputSchema),
			outputSchema: sorted(outputSchema),
		}));
	return `${JSON.stringify(contract, null, "\t")}\n`;
}
