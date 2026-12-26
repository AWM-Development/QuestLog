import {
	AmbiguousEntityError,
	ValidationError,
} from "@questlog/core/lib/errors.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseToolInput, withToolErrors } from "./errors.js";

describe("parseToolInput", () => {
	const schema = z
		.object({ a: z.number().optional(), b: z.object({ c: z.string() }) })
		.refine((input) => input.a !== undefined, { message: "a is needed" });

	it("returns the parsed input", () => {
		expect(parseToolInput(schema, { a: 1, b: { c: "x" } })).toEqual({
			a: 1,
			b: { c: "x" },
		});
	});

	it("names the path of each issue", () => {
		expect(() => parseToolInput(schema, { a: "1", b: {} })).toThrow(
			new ValidationError("a: Expected number, received string; b.c: Required"),
		);
	});

	it("gives a rule on the whole input without a path", () => {
		expect(() => parseToolInput(schema, { b: { c: "x" } })).toThrow(
			new ValidationError("a is needed"),
		);
	});
});

describe("withToolErrors", () => {
	it("maps AmbiguousEntityError to an AMBIGUOUS_ENTITY result carrying its candidates", async () => {
		const candidates = [
			{ id: "a", name: "Hall", type: "location", parentEntityId: "p1" },
			{ id: "b", name: "Hall", type: "location", parentEntityId: null },
		];
		const result = await withToolErrors(async () => {
			throw new AmbiguousEntityError(candidates);
		})();

		expect(result.isError).toBe(true);
		const first = result.content[0];
		const body = JSON.parse(first?.type === "text" ? first.text : "{}");
		expect(body.error.code).toBe("AMBIGUOUS_ENTITY");
		expect(body.error.candidates).toEqual(candidates);
	});
});
