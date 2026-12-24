import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	duplicateDeps,
	runDuplicateGuard,
	significantLines,
} from "./duplicate-guard.js";
import { gitFixture } from "./test-helpers.js";

/** `count` distinct statements, the same for the same `name`. */
const block = (name: string, count: number) =>
	Array.from({ length: count }, (_, i) => `\tconst ${name}${i} = ${i};`).join(
		"\n",
	);
const fn = (fnName: string, body: string) =>
	`export function ${fnName}() {\n${body}\n}\n`;

describe("significantLines", () => {
	it("drops blank, punctuation-only, comment and import lines", () => {
		const content = [
			'import { a } from "a";',
			"import {",
			"\tb,",
			'} from "b";',
			'export * from "./c.js";',
			"/**",
			" * doc",
			" */",
			"// note",
			"",
			"run(() => {",
			"});",
		].join("\n");
		expect(significantLines("x.ts", content)).toEqual([
			{ text: "run(() => {", line: 11 },
		]);
	});

	it("drops # comments in shell files only", () => {
		expect(significantLines("x.sh", "# c\necho hi\n")).toHaveLength(1);
		expect(significantLines("x.ts", "#count = 0;\n")).toHaveLength(1);
	});
});

describe("runDuplicateGuard", () => {
	let repo: ReturnType<typeof gitFixture>;
	beforeEach(() => {
		repo = gitFixture();
	});
	afterEach(() => repo.remove());

	const check = (
		before: Record<string, string>,
		after: Record<string, string | null>,
	) => {
		const base = repo.commit(before);
		repo.commit(after);
		return runDuplicateGuard(duplicateDeps(repo.dir, base));
	};

	it("fails on a block copied into a new file, naming both places", () => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ "src/b.ts": fn("b", block("x", 9)) },
		);
		expect(result.ok).toBe(false);
		expect(result.duplicates).toHaveLength(1);
		expect(result.duplicates[0]).toMatchObject({
			lines: 9,
			added: { path: "src/b.ts", start: 2, end: 10 },
			other: { path: "src/a.ts", start: 2, end: 10 },
		});
	});

	it("reads the added lines of a file with a space in its name", () => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ "src/my copy.ts": fn("b", block("x", 9)) },
		);
		expect(result.ok).toBe(false);
	});

	const preamble = fn("seed", block("p", 12)).replace("}\n", "");

	it("judges the added run alone when it follows an identical old preamble", () => {
		const whole = `${preamble}${block("x", 9)}\n}\n`;
		const result = check(
			{ "src/a.ts": whole, "src/b.ts": `${preamble}}\n` },
			{ "src/b.ts": whole },
		);
		expect(result.ok).toBe(false);
		expect(result.duplicates).toEqual([
			expect.objectContaining({
				lines: 9,
				added: { path: "src/b.ts", start: 14, end: 22 },
				other: { path: "src/a.ts", start: 14, end: 22 },
			}),
		]);
	});

	it("passes an added run under the minimum inside a longer match", () => {
		const whole = `${preamble}${block("x", 8)}\n}\n`;
		const result = check(
			{ "src/a.ts": whole, "src/b.ts": `${preamble}}\n` },
			{ "src/b.ts": whole },
		);
		expect(result.ok).toBe(true);
	});

	it("fails on a block the PR adds twice", () => {
		const result = check(
			{},
			{ "src/a.ts": fn("a", block("x", 9)) + fn("b", block("x", 9)) },
		);
		expect(result.duplicates).toHaveLength(1);
	});

	it("passes a copy one line short of the minimum", () => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 8)) },
			{ "src/b.ts": fn("b", block("x", 8)) },
		);
		expect(result.ok).toBe(true);
	});

	it.each([
		[11, true],
		[12, false],
	])("needs more lines between two test files: %i lines ok=%s", (n, ok) => {
		const result = check(
			{ "src/a.test.ts": fn("a", block("x", n)) },
			{ "src/b.test.ts": fn("b", block("x", n)) },
		);
		expect(result.ok).toBe(ok);
	});

	it("uses the source minimum for source copied into a test", () => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ "src/a.test.ts": fn("b", block("x", 9)) },
		);
		expect(result.ok).toBe(false);
	});

	const dup = {
		"src/a.ts": fn("a", block("x", 9)),
		"src/b.ts": fn("b", block("x", 9)),
	};

	it("passes an old duplicate the PR leaves alone", () => {
		expect(check(dup, { "src/c.ts": fn("c", block("y", 9)) }).ok).toBe(true);
	});

	it("passes an old duplicate edited on a line in both copies", () => {
		const edited = block("x", 9).replace("x4 = 4", "x4 = 44");
		const result = check(dup, {
			"src/a.ts": fn("a", edited),
			"src/b.ts": fn("b", edited),
		});
		expect(result.ok).toBe(true);
	});

	it("passes an old duplicate whose file is renamed", () => {
		const result = check(dup, {
			"src/b.ts": null,
			"src/moved/b.ts": dup["src/b.ts"],
		});
		expect(result.ok).toBe(true);
	});

	it("passes a block moved from one file to another", () => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ "src/a.ts": "export {};\n", "src/b.ts": fn("a", block("x", 9)) },
		);
		expect(result.ok).toBe(true);
	});

	it("fails when the PR adds a third copy of an old duplicate", () => {
		expect(check(dup, { "src/c.ts": fn("c", block("x", 9)) }).ok).toBe(false);
	});

	it.each([
		"src/db/migrations/0001.ts",
		"src/__snapshots__/a.ts",
		"src/types.d.ts",
		"dist/a.js",
		"pnpm-lock.yaml",
		"README.md",
		"Docs/mockups/a.jsx",
	])("ignores %s", (path) => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ [path]: fn("a", block("x", 9)) },
		);
		expect(result.ok).toBe(true);
	});

	it.each([
		["src/b.ts", `// @generated\n${fn("b", block("x", 9))}`],
		["src/b.gen.ts", fn("b", block("x", 9))],
		["src/b.snapshot.ts", fn("b", block("x", 9))],
		["src/generated/b.ts", fn("b", block("x", 9))],
	])("does not let %s opt out by calling itself generated", (path, content) => {
		const result = check(
			{ "src/a.ts": fn("a", block("x", 9)) },
			{ [path]: content },
		);
		expect(result.ok).toBe(false);
	});

	it("tells the author to share the code", () => {
		const base = repo.commit({ "src/a.ts": fn("a", block("x", 9)) });
		repo.commit({ "src/b.ts": fn("b", block("x", 9)) });
		const cli = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "duplicate-guard.ts"), base],
			{
				encoding: "utf-8",
				env: { ...process.env, GUARD_REPO_ROOT: repo.dir },
			},
		);
		expect(cli.status).toBe(1);
		expect(cli.stderr).toContain("src/b.ts:2-10 repeats src/a.ts:2-10");
		expect(cli.stderr).toContain("Share the code; don't disguise the copy.");
	});

	it("fails rather than pass when it finds no code to read", () => {
		expect(check({}, { "README.md": "x\n" }).ok).toBe(false);
	});
});
