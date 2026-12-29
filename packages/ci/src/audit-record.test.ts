import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAuditRecord } from "./audit-record.js";

const record = {
	finishedAt: "2026-12-27T17:30:00Z",
	start: "aaa",
	end: "bbb",
	filed: ["T-900"],
	flaky: [],
	slower: null,
	unfinished: [],
};

const report = (fields: object) =>
	`<!-- quality-audit\n${JSON.stringify({ ...record, ...fields }, null, "\t")}\n-->\n# Quality audit\n`;

describe("parseAuditRecord", () => {
	it("reads the machine part", () => {
		expect(parseAuditRecord(report({}), "a.md")).toEqual(record);
	});

	it("parses the example in quality-audit.md", () => {
		const command = readFileSync(
			new URL("../../../.claude/commands/quality-audit.md", import.meta.url),
			"utf8",
		);
		const example = command.match(
			/^ *<!-- quality-audit\n[\s\S]*?\n *-->$/m,
		)?.[0];
		const indent = example?.match(/^ */)?.[0] ?? "";

		const parsed = parseAuditRecord(
			(example ?? "").replaceAll(new RegExp(`^${indent}`, "gm"), ""),
			"quality-audit.md",
		);

		expect(Object.keys(parsed).sort()).toEqual(Object.keys(record).sort());
	});

	it.each([
		["no machine part", "# Quality audit\n"],
		["broken JSON", "<!-- quality-audit\n{\n-->\n"],
		["a machine part that isn't an object", "<!-- quality-audit\nnull\n-->\n"],
	])("throws on %s", (_name, content) => {
		expect(() => parseAuditRecord(content, "a.md")).toThrow(
			"bad audit report a.md",
		);
	});

	it.each([
		["finishedAt", "2026-12-27T17:30:00+01:00"],
		["finishedAt", "2026-12-27Z"],
		["start", 1],
		["end", undefined],
		["filed", "T-900"],
		["flaky", [1]],
		["slower", "build"],
		["slower", undefined],
		["unfinished", null],
	])("throws on a %s of %j", (field, value) => {
		expect(() => parseAuditRecord(report({ [field]: value }), "a.md")).toThrow(
			"bad audit report a.md",
		);
	});
});
