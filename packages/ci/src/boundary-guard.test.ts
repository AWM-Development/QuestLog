import { afterEach, describe, expect, it } from "vitest";
import { boundaryDeps, importsOf, runBoundaryGuard } from "./boundary-guard.js";
import { gitFixture } from "./test-helpers.js";

const manifests = Object.fromEntries(
	[
		"apps/web",
		"apps/observability-dashboard",
		"apps/server",
		"apps/mcp-stdio",
		"packages/core",
		"packages/ci",
	].map((dir) => [
		`${dir}/package.json`,
		JSON.stringify({ name: `@questlog/${dir.split("/")[1]}` }),
	]),
);

describe("importsOf", () => {
	it("finds every way a file names a module", () => {
		const source = [
			'import a from "a";',
			'import "b";',
			'export * from "c";',
			'const d = await import("d");',
			'const e = require("e");',
			'let f: import("f").F;',
			'vi.mock("g");',
			'import h = require("h");',
			'/// <reference types="i" />',
		];
		// The reference directive only counts at the top of a file.
		const found = importsOf("x.ts", [source.at(-1), ...source].join("\n"));
		expect(found.map((i) => i.specifier).sort()).toEqual(
			["a", "b", "c", "d", "e", "f", "g", "h", "i"].sort(),
		);
	});

	it("ignores a module named in a comment or string", () => {
		expect(importsOf("x.ts", '// from "a"\nconst s = "import b";')).toEqual([]);
	});
});

describe("runBoundaryGuard", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	const check = (path: string, source: string) => {
		repo = gitFixture();
		repo.commit({ ...manifests, [path]: source });
		return runBoundaryGuard(boundaryDeps(repo.dir));
	};
	const router = "@questlog/server/routers/_app.js";

	it.each([
		["apps/web/src/a.ts", 'import { x } from "@questlog/server/x.js";'],
		["apps/web/src/a.ts", 'import x from "../../server/src/x.js";'],
		["packages/core/src/a.ts", 'import x from "@questlog/web";'],
		[
			"packages/core/src/a.ts",
			'export * from "../../../apps/server/src/x.js";',
		],
		["apps/server/src/a.ts", 'import x from "@questlog/ci/guard-utils.js";'],
		["packages/core/src/a.ts", 'await import("../../ci/src/plan-scope.js");'],
		["packages/ci/src/a.ts", 'import x from "@questlog/server/x.js";'],
		["apps/web/src/a.ts", `import { AppRouter } from "${router}";`],
		["apps/web/src/a.ts", `import { type AppRouter } from "${router}";`],
		["apps/web/src/a.ts", `import type { AppRouter, Other } from "${router}";`],
		["apps/web/src/a.ts", 'import type { X } from "@questlog/server/x.js";'],
		["apps/server/src/a.ts", 'import type { AppRouter } from "@questlog/web";'],
		[
			"apps/mcp-stdio/src/other.e2e.test.ts",
			'import { buildApp } from "@questlog/server/server.js";',
		],
	])("fails %s: %s", (path, source) => {
		const result = check(path, source);
		expect(result.ok).toBe(false);
		expect(result.violations).toHaveLength(1);
		expect(result.violations[0]).toContain(`${path}:1`);
		expect(result.violations[0]).toMatch(/import type.*in its own PR/);
	});

	it.each([
		["apps/web/src/a.ts", `import type { AppRouter } from "${router}";`],
		[
			"apps/observability-dashboard/src/a.ts",
			`import type { AppRouter } from "${router}";`,
		],
		[
			"apps/mcp-stdio/src/query-lore.e2e.test.ts",
			'import { buildApp } from "@questlog/server/server.js";',
		],
		[
			"packages/core/src/usage-capture/shift-limits.test.ts",
			'import "../../../ci/src/test-setup.js";',
		],
		["apps/server/src/a.ts", 'import x from "@questlog/core";'],
		["apps/web/src/a.ts", 'import x from "@/lib/trpc.js";'],
		["apps/web/src/a/b.ts", 'import x from "../c.js";'],
		["packages/ci/src/a.ts", 'import x from "@questlog/core";'],
	])("passes %s: %s", (path, source) => {
		expect(check(path, source).violations).toEqual([]);
	});

	it("fails rather than pass when it finds no workspace", () => {
		repo = gitFixture();
		repo.commit({ "a.ts": "export {};" });
		expect(runBoundaryGuard(boundaryDeps(repo.dir)).ok).toBe(false);
	});
});
