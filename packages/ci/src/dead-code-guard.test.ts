import { describe, expect, it } from "vitest";
import {
	type DeadCodeDeps,
	parseKnipReport,
	productionConfig,
	runDeadCodeGuard,
	serializeBaseline,
} from "./dead-code-guard.js";

// Trimmed from `knip --reporter json` output.
const REPORT = JSON.stringify({
	issues: [
		{
			file: "packages/core/src/services/b.service.ts",
			exports: [
				{ name: "zed", line: 4 },
				{ name: "alpha", line: 9 },
			],
			types: [],
			enumMembers: [{ name: "Gone", namespace: "Status" }],
		},
		{
			file: "apps/web/src/orphan.ts",
			files: [{ name: "apps/web/src/orphan.ts" }],
		},
		{
			file: "apps/web/package.json",
			dependencies: [{ name: "left-pad" }],
			duplicates: [[{ name: "b" }, { name: "a" }]],
		},
	],
});

const FINDINGS = [
	{ type: "dependencies", file: "apps/web/package.json", name: "left-pad" },
	{ type: "duplicates", file: "apps/web/package.json", name: "a, b" },
	{
		type: "enumMembers",
		file: "packages/core/src/services/b.service.ts",
		name: "Status.Gone",
	},
	{
		type: "exports",
		file: "packages/core/src/services/b.service.ts",
		name: "alpha",
	},
	{
		type: "exports",
		file: "packages/core/src/services/b.service.ts",
		name: "zed",
	},
	{
		type: "files",
		file: "apps/web/src/orphan.ts",
		name: "apps/web/src/orphan.ts",
	},
];

// One knip pass: the JSON report, then the file-count reporter's line.
const pass = (report: string, processed = 3) =>
	`${report}\n{"processed":${processed}}\n`;
const EMPTY = JSON.stringify({ issues: [] });

function run(
	baseline: string | null,
	args: string[] = [],
	passes: string[] = [pass(REPORT)],
) {
	let written: string | null = null;
	const deps: DeadCodeDeps = {
		knipRuns: () => passes,
		readBaseline: () => baseline,
		writeBaseline: (content) => {
			written = content;
		},
	};
	const result = runDeadCodeGuard(deps, args);
	return { ...result, text: result.lines.join("\n"), written };
}

const without = (name: string) => FINDINGS.filter((f) => f.name !== name);
const GONE = { type: "exports", file: "apps/web/src/old.ts", name: "removed" };

describe("parseKnipReport", () => {
	it("returns sorted (type, file, name) identities, ignoring line numbers", () => {
		expect(parseKnipReport(REPORT)).toEqual(FINDINGS);
	});
});

describe("serializeBaseline", () => {
	it("writes one entry per line, the same for any input order", () => {
		const text = serializeBaseline([...FINDINGS].reverse());
		expect(text).toBe(serializeBaseline(FINDINGS));
		expect(text.split("\n")).toHaveLength(FINDINGS.length + 3);
		expect(JSON.parse(text)).toEqual(FINDINGS);
	});

	it("writes an empty list as valid JSON", () => {
		expect(JSON.parse(serializeBaseline([]))).toEqual([]);
	});
});

describe("runDeadCodeGuard", () => {
	it("passes when every finding is in the baseline", () => {
		const result = run(serializeBaseline(FINDINGS));
		expect(result.ok).toBe(true);
		expect(result.text).toBe(
			"✅ Dead-code guard passed — no new findings (6 in knip-baseline.json).",
		);
		expect(result.written).toBeNull();
	});

	it("fails on a finding not in the baseline, saying how to fix it", () => {
		const result = run(serializeBaseline(without("zed")));
		expect(result.ok).toBe(false);
		expect(result.text).toBe(
			[
				"❌ 1 new finding not in knip-baseline.json:",
				"   unused export `zed` in packages/core/src/services/b.service.ts",
				"Delete it, drop its `export` if only that file uses it, or use it. If it is a real entry point knip can't see, declare it in knip.jsonc.",
				"If it has to stay unused, add its line to knip-baseline.json by hand. That shows in the PR diff, so say why in the description:",
				'   {"type":"exports","file":"packages/core/src/services/b.service.ts","name":"zed"}',
			].join("\n"),
		);
	});

	it("compares by identity, not by count", () => {
		const result = run(serializeBaseline([...without("zed"), GONE]));
		expect(result.ok).toBe(false);
		expect(result.text).toContain("unused export `zed`");
		expect(result.text).toContain("unused export `removed`");
	});

	it("names files and dependencies for what they are", () => {
		const result = run("[]");
		expect(result.text).toContain("   unused file apps/web/src/orphan.ts\n");
		expect(result.text).toContain(
			"   unused dependency `left-pad` in apps/web/package.json\n",
		);
	});

	it("fails on a stale baseline entry, giving the update command", () => {
		const result = run(serializeBaseline([...FINDINGS, GONE]));
		expect(result.ok).toBe(false);
		expect(result.text).toBe(
			[
				"❌ 1 entry in knip-baseline.json no longer occurs:",
				"   unused export `removed` in apps/web/src/old.ts",
				"Run `pnpm dead-code:check --update` and commit knip-baseline.json. It only removes entries.",
			].join("\n"),
		);
		expect(result.written).toBeNull();
	});

	it("--update removes stale entries", () => {
		const result = run(serializeBaseline([...FINDINGS, GONE]), ["--update"]);
		expect(result.ok).toBe(true);
		expect(result.written).toBe(serializeBaseline(FINDINGS));
	});

	it("--update never adds a new finding", () => {
		const result = run(serializeBaseline([...without("zed"), GONE]), [
			"--update",
		]);
		expect(result.ok).toBe(false);
		expect(result.written).toBe(serializeBaseline(without("zed")));
		expect(result.text).toContain("unused export `zed`");
	});

	it("--update creates a baseline when there is none", () => {
		const result = run(null, ["--update"]);
		expect(result.ok).toBe(true);
		expect(result.written).toBe(serializeBaseline(FINDINGS));
	});

	it("fails when the baseline is missing", () => {
		expect(run(null).ok).toBe(false);
	});

	it("throws on an unknown argument", () => {
		expect(() => run("[]", ["--updte"])).toThrow("--updte");
	});
});

describe("a knip run that looked at nothing", () => {
	it.each(["[]", serializeBaseline(FINDINGS)])(
		"fails when no file was processed (baseline %#)",
		(baseline) => {
			expect(() => run(baseline, ["--update"], [pass(EMPTY, 0)])).toThrow(
				"knip processed no files",
			);
		},
	);

	it("fails when any pass processed no files", () => {
		expect(() => run("[]", [], [pass(REPORT), pass(EMPTY, 0)])).toThrow(
			"knip processed no files",
		);
	});

	it("fails when the file count is missing", () => {
		expect(() => run("[]", [], [EMPTY])).toThrow("knip processed no files");
	});

	it.each([[[] as string[]], [["--update"]]])(
		"fails on no findings while the baseline has entries, writing nothing %j",
		(args) => {
			const result = run(serializeBaseline(FINDINGS), args, [pass(EMPTY)]);
			expect(result.ok).toBe(false);
			expect(result.written).toBeNull();
			expect(result.text).toContain("knip reported no findings at all");
		},
	);

	it("passes on no findings with an empty baseline", () => {
		expect(run("[]", [], [pass(EMPTY)]).ok).toBe(true);
	});
});

describe("two passes", () => {
	const testOnly = JSON.stringify({
		issues: [{ file: "apps/web/src/x.ts", exports: [{ name: "onlyTested" }] }],
	});

	it("reports what only the second pass finds, once per identity", () => {
		const result = run(
			serializeBaseline(FINDINGS),
			[],
			[pass(REPORT), pass(testOnly), pass(REPORT)],
		);
		expect(result.ok).toBe(false);
		expect(result.text).toContain("❌ 1 new finding ");
		expect(result.text).toContain("unused export `onlyTested`");
	});
});

describe("productionConfig", () => {
	it("derives the second pass's config from a commented knip.jsonc", () => {
		const config = JSON.parse(
			productionConfig(`{
				// comment
				"includeEntryExports": true,
				"ignoreExportsUsedInFile": { "type": true },
				"ignore": ["a/**"],
			}`),
		);
		expect(config.includeEntryExports).toBe(true);
		expect(config.ignoreExportsUsedInFile).toBe(true);
		expect(config.ignore).toContain("a/**");
		expect(config.ignore).toContain("**/test-helpers.ts");
	});

	it("throws on a config it can't parse", () => {
		expect(() => productionConfig("{ nope")).toThrow("knip.jsonc");
	});
});
