import { describe, expect, it } from "vitest";
import { inScope, parseFilesInScope } from "./plan-scope.js";

const ticket = (plan: string) =>
	`# T-1\n\nContext files (load ONLY these):\n  - ctx.ts\n\n## Plan\n\n${plan}\n`;

describe("parseFilesInScope", () => {
	it("reads the list, dropping (new) markers, notes and backticks", () => {
		const content = ticket(
			[
				"**Files in scope:**",
				"  - apps/web/package.json",
				"  - apps/web/e2e/seed.ts (new)",
				"  - `packages/ci/**` (the guards)",
				"",
				"**Tests:** none",
				"  - not/this.ts",
			].join("\n"),
		);
		expect(parseFilesInScope(content)).toEqual([
			"apps/web/package.json",
			"apps/web/e2e/seed.ts",
			"packages/ci/**",
		]);
	});

	it("is null for a ticket with no Plan", () => {
		expect(parseFilesInScope("**Files in scope:**\n  - a.ts\n")).toBeNull();
	});

	it("ignores a Plan quoted in a code fence", () => {
		const content = "```\n## Plan\n**Files in scope:**\n  - a.ts\n```\n";
		expect(parseFilesInScope(content)).toBeNull();
	});

	it("is empty for a Plan that lists nothing", () => {
		expect(parseFilesInScope(ticket("**Goal:** x"))).toEqual([]);
	});
});

describe("parseFilesInScope on a list it can't fully read", () => {
	const list = (...lines: string[]) =>
		ticket(["**Files in scope:**", "  - a.ts", ...lines].join("\n"));

	it.each([
		["an unbulleted sublabel", ["", "New files:", "  - b.ts"]],
		["a bold sublabel", ["", "**New files:**", "  - b.ts"]],
		["a subheading", ["### New", "  - b.ts"]],
		["a fenced block", ["```", "b.ts", "```", "  - c.ts"]],
		["two paths on a line", ["  - b.ts, c.ts"]],
		["a second path after a space", ["  - b.ts c.ts"]],
		["a second backticked path", ["  - `b.ts` and `c.ts`"]],
		["a label for a bullet", ["  - New:", "    - b.ts"]],
	])("throws on %s", (_, lines) => {
		expect(() => parseFilesInScope(list(...lines))).toThrow(
			/Files in scope: can't read/,
		);
	});

	it("throws on a path beside the header", () => {
		expect(() => parseFilesInScope(ticket("**Files in scope:** a.ts"))).toThrow(
			/can't read/,
		);
	});

	it.each(["**Tests:** x", "**Risk:** routine", "**Agent:** Sonnet"])(
		"ends the list at %s",
		(field) => {
			const content = list("", "  - b.ts (new) — why", "", field, "  - c.ts");
			expect(parseFilesInScope(content)).toEqual(["a.ts", "b.ts"]);
		},
	);
});

describe("inScope", () => {
	it.each([
		["a/b.ts", "a/b.ts", true],
		["a/b.ts", "a/b.tsx", false],
		["a/*.ts", "a/b.ts", true],
		["a/*.ts", "a/b/c.ts", false],
		["a/**", "a/b/c.ts", true],
		["a/**/c.ts", "a/c.ts", true],
		["a/**/c.ts", "a/x/y/c.ts", true],
		["a/**/c.ts", "a/xc.ts", false],
		["a/{b,c}.ts", "a/c.ts", true],
		["a/", "a/b.ts", true],
		["a/[id].ts", "a/[id].ts", true],
		["a/b.ts", "a/bxts", false],
	])("%s against %s is %s", (entry, path, expected) => {
		expect(inScope(path, [entry])).toBe(expected);
	});
});
