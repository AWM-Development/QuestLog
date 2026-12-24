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
