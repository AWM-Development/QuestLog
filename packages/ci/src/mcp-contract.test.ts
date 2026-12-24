import { describe, expect, it } from "vitest";
import { type ContractTool, breakingChanges } from "./mcp-contract.js";

type Schema = Record<string, unknown>;

function input(properties: Schema, required: string[] = []): Schema {
	return { type: "object", properties, required };
}

function tool(overrides: Partial<ContractTool> = {}): ContractTool {
	return {
		name: "query_lore",
		description: "Search lore",
		inputSchema: input(
			{
				query: { type: "string", maxLength: 100 },
				kind: { type: "string", enum: ["npc", "item"] },
				filter: input({ tag: { type: "string" } }),
			},
			["query"],
		),
		outputSchema: input(
			{
				results: {
					type: "array",
					items: input({ id: { type: "string" } }, ["id"]),
				},
				total: { type: "integer" },
			},
			["results", "total"],
		),
		...overrides,
	};
}

/** `before` with one input property replaced. */
function withInput(name: string, schema: unknown, required = ["query"]) {
	const base = tool().inputSchema as { properties: Schema };
	return tool({
		inputSchema: input({ ...base.properties, [name]: schema }, required),
	});
}

function withOutput(properties: Schema, required = ["results", "total"]) {
	return tool({ outputSchema: input(properties, required) });
}

const results = {
	type: "array",
	items: input({ id: { type: "string" } }, ["id"]),
};

function run(after: ContractTool[], before: ContractTool[] = [tool()]) {
	return breakingChanges(before, after).map((c) => `${c.tool}: ${c.change}`);
}

describe("breakingChanges — breaking", () => {
	it("flags a removed tool", () => {
		expect(run([])).toEqual(["query_lore: tool removed or renamed"]);
	});

	it("flags a renamed tool under its old name", () => {
		expect(run([tool({ name: "search_lore" })])).toEqual([
			"query_lore: tool removed or renamed",
		]);
	});

	it.each<[string, ContractTool, string]>([
		[
			"a removed input property",
			tool({
				inputSchema: input(
					{
						query: { type: "string", maxLength: 100 },
						filter: input({ tag: { type: "string" } }),
					},
					["query"],
				),
			}),
			'input "kind" removed',
		],
		[
			"a new required input",
			withInput("campaignId", { type: "string" }, ["query", "campaignId"]),
			'input "campaignId" is now required',
		],
		[
			"an input made required",
			tool({
				inputSchema: {
					...(tool().inputSchema as Schema),
					required: ["query", "kind"],
				},
			}),
			'input "kind" is now required',
		],
		[
			"a retyped input",
			withInput("query", { type: "number" }),
			'input "query" no longer accepts type "string"',
		],
		[
			"a narrowed enum",
			withInput("kind", { type: "string", enum: ["npc"] }),
			'input "kind" no longer accepts "item"',
		],
		[
			"a new enum on a free string",
			withInput("query", { type: "string", maxLength: 100, enum: ["a"] }),
			'input "query" is now limited to a fixed set of values',
		],
		[
			"a tightened upper limit",
			withInput("query", { type: "string", maxLength: 50 }),
			'input "query" tightened maxLength',
		],
		[
			"a new lower limit",
			withInput("query", { type: "string", maxLength: 100, minLength: 1 }),
			'input "query" tightened minLength',
		],
		[
			"a new pattern",
			withInput("query", { type: "string", maxLength: 100, pattern: "^a" }),
			'input "query" changed pattern',
		],
		[
			"additionalProperties turned off",
			tool({
				inputSchema: {
					...(tool().inputSchema as Schema),
					additionalProperties: false,
				},
			}),
			'input "(root)" no longer accepts additional properties',
		],
		[
			"a removed nested property",
			withInput("filter", input({})),
			'input "filter.tag" removed',
		],
		[
			"a removed output field",
			withOutput({ results }, ["results"]),
			'output "total" removed',
		],
		[
			"a retyped output field",
			withOutput({ results, total: { type: "string" } }),
			'output "total" may now be type "string"',
		],
		[
			"an output field that became nullable",
			withOutput({
				results,
				total: { anyOf: [{ type: "integer" }, { type: "null" }] },
			}),
			'output "total" may now be type "null"',
		],
		[
			"an output field no longer guaranteed",
			withOutput({ results, total: { type: "integer" } }, ["results"]),
			'output "total" is no longer always present',
		],
		[
			"a removed field inside an output array",
			withOutput({
				results: { type: "array", items: input({}) },
				total: { type: "integer" },
			}),
			'output "results[].id" removed',
		],
		[
			"a removed output schema",
			tool({ outputSchema: undefined }),
			'output "(root)" schema removed',
		],
	])("flags %s", (_label, after, change) => {
		expect(run([after])).toEqual([`query_lore: ${change}`]);
	});

	it("flags a changed keyword it does not understand", () => {
		expect(
			run([withInput("query", { type: "string", maxLength: 100, not: {} })]),
		).toEqual(['query_lore: input "query" changed not']);
	});

	it("follows $ref", () => {
		const before = tool({
			inputSchema: input({
				a: { type: "string", enum: ["x", "y"] },
				b: { $ref: "#/properties/a" },
			}),
		});
		const after = tool({
			inputSchema: input({
				a: { type: "string", enum: ["x", "y"] },
				b: { type: "string", enum: ["x"] },
			}),
		});
		expect(run([after], [before])).toEqual([
			'query_lore: input "b" no longer accepts "y"',
		]);
	});
});

describe("breakingChanges — constraints beside anyOf, oneOf and $ref", () => {
	const union = [{ type: "string" }, { type: "null" }];
	const defs = { short: { type: "string", maxLength: 100 } };
	const root = (query: Schema) =>
		tool({ inputSchema: { ...input({ query }), $defs: defs } });

	it.each<[string, Schema, Schema, string]>([
		[
			"a limit added beside anyOf",
			{ anyOf: union },
			{ anyOf: union, maxLength: 5 },
			"tightened maxLength",
		],
		[
			"a pattern added beside oneOf",
			{ oneOf: union },
			{ oneOf: union, pattern: "^a" },
			"changed pattern",
		],
		[
			"a limit tightened beside $ref",
			{ $ref: "#/$defs/short" },
			{ $ref: "#/$defs/short", maxLength: 5 },
			"tightened maxLength",
		],
		[
			"a second pattern beside a branch's own",
			{ anyOf: [{ type: "string", pattern: "^a" }] },
			{ anyOf: [{ type: "string", pattern: "^a" }], pattern: "b$" },
			"changed allOf",
		],
	])("flags %s", (_label, before, after, problem) => {
		expect(run([root(after)], [root(before)])).toContain(
			`query_lore: input "query" ${problem}`,
		);
	});

	it.each([
		["outside the schema", "other.json#/x"],
		["at a missing target", "#/$defs/nope"],
		["at an anchor", "#short"],
		["only at itself", "#/$defs/loop"],
	])("flags a $ref %s", (_label, $ref) => {
		const schema = tool({
			inputSchema: {
				...input({ query: { $ref } }),
				$defs: { loop: { $ref: "#/$defs/loop" } },
			},
		});
		expect(run([schema], [schema])).toContain(
			'query_lore: input "query" has a $ref that cannot be followed',
		);
	});

	it("allows the same constraints left unchanged", () => {
		const schema = root({ anyOf: union, $ref: "#/$defs/short", minLength: 1 });
		expect(run([schema], [schema])).toEqual([]);
	});
});

describe("breakingChanges — not breaking", () => {
	it.each<[string, ContractTool[]]>([
		["no change", [tool()]],
		["a new tool", [tool(), tool({ name: "new_tool" })]],
		["a description edit", [tool({ description: "Different words" })]],
		[
			"a property description edit",
			[
				withInput("query", {
					type: "string",
					maxLength: 100,
					description: "new",
				}),
			],
		],
		["a new optional input", [withInput("limit", { type: "integer" })]],
		["a widened enum", [withInput("kind", { type: "string" })]],
		["a raised limit", [withInput("query", { type: "string" })]],
		[
			"an input that became nullable",
			[
				withInput("query", {
					anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }],
				}),
			],
		],
		[
			"a new output field",
			[
				withOutput({
					results,
					total: { type: "integer" },
					extra: { type: "string" },
				}),
			],
		],
	])("allows %s", (_label, after) => {
		expect(run(after)).toEqual([]);
	});

	it("allows a new output schema", () => {
		expect(run([tool()], [tool({ outputSchema: undefined })])).toEqual([]);
	});
});
