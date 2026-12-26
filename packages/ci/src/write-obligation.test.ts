// ci.yml's write-obligation step is inline bash, so these run the step's own
// script rather than a copy of it.
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const workflow = readFileSync(
	resolve(__dirname, "../../../.github/workflows/ci.yml"),
	"utf-8",
);

function stepScript(name: string): string {
	const step = workflow.split(`- name: ${name}\n`)[1] ?? "";
	const lines = (step.split("run: |\n")[1] ?? "").split("\n");
	const end = lines.findIndex(
		(line) => line !== "" && !line.startsWith("          "),
	);
	return lines.slice(0, end === -1 ? lines.length : end).join("\n");
}

const script = stepScript("Check write obligation for sensitive file changes");

let checkout = "";
const write = (path: string, content: string) => {
	mkdirSync(dirname(join(checkout, path)), { recursive: true });
	writeFileSync(join(checkout, path), content);
};

beforeAll(() => {
	checkout = mkdtempSync(join(tmpdir(), "write-obligation-"));
	write("Docs/IMPLEMENTATION_NOTES.md", "# Notes\n");
	write("Docs/implementation-notes.d/README.md", "# Rules\n");
	write("Docs/implementation-notes.d/T-000.md", "## T-000 — x\n");
	write("Docs/implementation-notes.d/empty.md", "\n  \n");
	write("Docs/changelog.d/T-000.md", "### Added — T-000\n");
	for (const page of ["Database", "Home", "_Sidebar", "Page-format"]) {
		write(`Docs/wiki/${page}.md`, "# Page\n");
	}
	write("Docs/wiki/Empty.md", "\n  \n");
});

afterAll(() => {
	rmSync(checkout, { recursive: true, force: true });
});

const run = (...changed: string[]) =>
	spawnSync("bash", ["-eo", "pipefail", "-c", script], {
		cwd: checkout,
		encoding: "utf-8",
		env: {
			...process.env,
			PR_TITLE: "T-000: example",
			CHANGED: ["packages/core/src/services/a.service.ts", ...changed].join(
				"\n",
			),
		},
	}).status;

describe("write-obligation step", () => {
	it("accepts a notes fragment", () => {
		expect(run("Docs/implementation-notes.d/T-000.md")).toBe(0);
	});

	it("accepts a wiki page", () => {
		expect(run("Docs/wiki/Database.md")).toBe(0);
	});

	it("doesn't count the wiki's home, sidebar or format guide", () => {
		expect(run("Docs/wiki/Home.md")).toBe(1);
		expect(run("Docs/wiki/_Sidebar.md")).toBe(1);
		expect(run("Docs/wiki/Page-format.md")).toBe(1);
	});

	it("doesn't count a deleted or empty wiki page", () => {
		expect(run("Docs/wiki/Deleted.md")).toBe(1);
		expect(run("Docs/wiki/Empty.md")).toBe(1);
	});

	it("accepts an edit to the shared notes file", () => {
		expect(run("Docs/IMPLEMENTATION_NOTES.md")).toBe(0);
	});

	it("doesn't count a deleted or empty fragment", () => {
		expect(run("Docs/implementation-notes.d/deleted.md")).toBe(1);
		expect(run("Docs/implementation-notes.d/empty.md")).toBe(1);
	});

	it("fails with neither", () => {
		expect(run()).toBe(1);
	});

	it("doesn't count the folder's README or a changelog fragment", () => {
		expect(run("Docs/implementation-notes.d/README.md")).toBe(1);
		expect(run("Docs/changelog.d/T-000.md")).toBe(1);
	});
});
