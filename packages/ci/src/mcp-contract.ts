// Which differences between two MCP contract snapshots break a client
// (Docs/AUTOPILOT_MANDATE.md § 7). Lives here so that weakening it is itself
// on the must-approve list.
import { isDeepStrictEqual } from "node:util";

export interface ContractTool {
	name: string;
	description?: string;
	inputSchema: unknown;
	outputSchema?: unknown;
}

export interface BreakingChange {
	tool: string;
	change: string;
}

type Schema = Record<string, unknown>;

/** Input breaks when it accepts less than before; output when it can return something new or omit something. */
type Side = "input" | "output";

interface Context {
	side: Side;
	beforeRoot: unknown;
	afterRoot: unknown;
	report: (path: string, problem: string) => void;
}

const LOWER_LIMITS = [
	"minLength",
	"minimum",
	"exclusiveMinimum",
	"minItems",
	"minProperties",
];
const UPPER_LIMITS = [
	"maxLength",
	"maximum",
	"exclusiveMaximum",
	"maxItems",
	"maxProperties",
];
const EXACT_CONSTRAINTS = ["pattern", "format", "multipleOf", "uniqueItems"];

const UNDERSTOOD = new Set([
	...LOWER_LIMITS,
	...UPPER_LIMITS,
	...EXACT_CONSTRAINTS,
	"type",
	"enum",
	"const",
	"properties",
	"required",
	"additionalProperties",
	"items",
	"anyOf",
	"oneOf",
	"$ref",
	// Annotations: no effect on what is accepted.
	"$schema",
	"title",
	"description",
	"default",
	"examples",
	"definitions",
	"$defs",
]);

function isObject(value: unknown): value is Schema {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deref(schema: unknown, root: unknown): Schema {
	let current = schema;
	const seen = new Set<string>();
	while (isObject(current) && typeof current.$ref === "string") {
		const ref = current.$ref;
		if (seen.has(ref) || !ref.startsWith("#")) break;
		seen.add(ref);
		current = ref
			.split("/")
			.slice(1)
			.reduce<unknown>(
				(node, key) => (node as Schema | undefined)?.[key],
				root,
			);
	}
	return isObject(current) ? current : {};
}

/** A union, written as anyOf, oneOf or a list of types, as its alternatives. */
function variants(schema: unknown, root: unknown): Schema[] {
	const resolved = deref(schema, root);
	const union = resolved.anyOf ?? resolved.oneOf;
	if (Array.isArray(union)) {
		return union.flatMap((member) => variants(member, root));
	}
	if (Array.isArray(resolved.type)) {
		return resolved.type.map((type) => ({ ...resolved, type }));
	}
	return [resolved];
}

function typeCovers(wide: Schema, narrow: Schema): boolean {
	return (
		wide.type === undefined ||
		wide.type === narrow.type ||
		(wide.type === "number" && narrow.type === "integer")
	);
}

function allowedValues(schema: Schema): unknown[] | undefined {
	if (schema.const !== undefined) return [schema.const];
	return Array.isArray(schema.enum) ? schema.enum : undefined;
}

function compare(
	ctx: Context,
	before: unknown,
	after: unknown,
	path: string,
	depth = 0,
): void {
	// A recursive schema stops here; anything deeper was compared on the way.
	if (depth > 20) return;
	const beforeVariants = variants(before, ctx.beforeRoot);
	const afterVariants = variants(after, ctx.afterRoot);
	const isInput = ctx.side === "input";
	// Every old input must still be accepted; every new output must have been
	// possible before.
	const narrow = isInput ? beforeVariants : afterVariants;
	const wide = isInput ? afterVariants : beforeVariants;

	for (const variant of narrow) {
		const attempts = wide
			.filter((candidate) => typeCovers(candidate, variant))
			.map((candidate) => {
				const problems: [string, string][] = [];
				const attempt: Context = {
					...ctx,
					report: (at, problem) => problems.push([at, problem]),
				};
				if (isInput) compareOne(attempt, variant, candidate, path, depth);
				else compareOne(attempt, candidate, variant, path, depth);
				return problems;
			})
			.sort((a, b) => a.length - b.length);
		const [best] = attempts;
		if (!best) {
			const verb = isInput ? "no longer accepts" : "may now be";
			ctx.report(path, `${verb} type "${variant.type ?? "any"}"`);
			continue;
		}
		for (const [at, problem] of best) ctx.report(at, problem);
	}
}

function compareOne(
	ctx: Context,
	before: Schema,
	after: Schema,
	path: string,
	depth: number,
): void {
	if (ctx.side === "input") compareConstraints(ctx, before, after, path);
	else {
		for (const key of ["allOf", "patternProperties", "prefixItems"]) {
			if (!isDeepStrictEqual(before[key], after[key])) {
				ctx.report(path, `changed ${key}`);
			}
		}
	}
	compareProperties(ctx, before, after, path, depth);

	if (Array.isArray(before.items) || Array.isArray(after.items)) {
		if (!isDeepStrictEqual(before.items, after.items)) {
			ctx.report(path, "changed items");
		}
	} else if (before.items !== undefined || after.items !== undefined) {
		compare(ctx, before.items, after.items, `${path}[]`, depth + 1);
	}

	const extra = [before.additionalProperties, after.additionalProperties];
	if (extra.some(isObject) && extra.every((value) => value !== false)) {
		compare(ctx, extra[0], extra[1], `${path}.*`, depth + 1);
	}
}

function compareConstraints(
	ctx: Context,
	before: Schema,
	after: Schema,
	path: string,
): void {
	const next = allowedValues(after);
	if (next) {
		const previous = allowedValues(before);
		if (!previous) {
			ctx.report(path, "is now limited to a fixed set of values");
		} else {
			for (const value of previous) {
				if (!next.some((other) => isDeepStrictEqual(other, value))) {
					ctx.report(path, `no longer accepts ${JSON.stringify(value)}`);
				}
			}
		}
	}

	const tightened = (key: string, direction: 1 | -1) =>
		typeof after[key] === "number" &&
		(typeof before[key] !== "number" ||
			((after[key] as number) - (before[key] as number)) * direction > 0);
	for (const key of LOWER_LIMITS) {
		if (tightened(key, 1)) ctx.report(path, `tightened ${key}`);
	}
	for (const key of UPPER_LIMITS) {
		if (tightened(key, -1)) ctx.report(path, `tightened ${key}`);
	}
	for (const key of EXACT_CONSTRAINTS) {
		if (
			after[key] !== undefined &&
			after[key] !== false &&
			after[key] !== before[key]
		) {
			ctx.report(path, `changed ${key}`);
		}
	}

	if (
		before.additionalProperties !== false &&
		after.additionalProperties === false
	) {
		ctx.report(path, "no longer accepts additional properties");
	}

	// Fail closed on anything this comparison has no rule for.
	for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (!UNDERSTOOD.has(key) && !isDeepStrictEqual(before[key], after[key])) {
			ctx.report(path, `changed ${key}`);
		}
	}
}

function compareProperties(
	ctx: Context,
	before: Schema,
	after: Schema,
	path: string,
	depth: number,
): void {
	const previous = isObject(before.properties) ? before.properties : {};
	const next = isObject(after.properties) ? after.properties : {};
	const child = (key: string) => (path ? `${path}.${key}` : key);

	for (const key of Object.keys(previous)) {
		if (!Object.hasOwn(next, key)) ctx.report(child(key), "removed");
		else compare(ctx, previous[key], next[key], child(key), depth + 1);
	}

	const wasRequired = (before.required ?? []) as string[];
	const isRequired = (after.required ?? []) as string[];
	if (ctx.side === "input") {
		for (const key of isRequired) {
			if (!wasRequired.includes(key)) {
				ctx.report(child(key), "is now required");
			}
		}
		return;
	}
	for (const key of wasRequired) {
		if (!isRequired.includes(key) && Object.hasOwn(next, key)) {
			ctx.report(child(key), "is no longer always present");
		}
	}
}

/** Every way `after` breaks a client written against `before`. */
export function breakingChanges(
	before: ContractTool[],
	after: ContractTool[],
): BreakingChange[] {
	const changes: BreakingChange[] = [];
	const next = new Map(after.map((tool) => [tool.name, tool]));

	for (const previous of before) {
		const tool = previous.name;
		const current = next.get(tool);
		if (!current) {
			changes.push({ tool, change: "tool removed or renamed" });
			continue;
		}
		const check = (side: Side, a: unknown, b: unknown) =>
			compare(
				{
					side,
					beforeRoot: a,
					afterRoot: b,
					report: (path, problem) =>
						changes.push({
							tool,
							change: `${side} "${path || "(root)"}" ${problem}`,
						}),
				},
				a,
				b,
				"",
			);

		check("input", previous.inputSchema, current.inputSchema);
		if (previous.outputSchema === undefined) continue;
		if (current.outputSchema === undefined) {
			changes.push({ tool, change: 'output "(root)" schema removed' });
		} else {
			check("output", previous.outputSchema, current.outputSchema);
		}
	}
	return changes;
}
