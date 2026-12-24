import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveCommit } from "./build.commit.mjs";

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function gitDir(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "build-commit-"));
	dirs.push(dir);
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), content);
	}
	return dir;
}

describe("resolveCommit", () => {
	it("prefers the build argument to what .git says", () => {
		const dir = gitDir({ HEAD: `${OTHER}\n` });
		expect(resolveCommit({ buildArg: SHA, gitDir: dir })).toBe(SHA);
	});

	it.each<[string, Record<string, string>]>([
		["a detached HEAD", { HEAD: `${SHA}\n` }],
		[
			"a branch ref",
			{ HEAD: "ref: refs/heads/develop\n", "refs/heads/develop": `${SHA}\n` },
		],
		[
			"a packed ref",
			{
				HEAD: "ref: refs/heads/develop\n",
				"packed-refs": `# pack-refs\n${OTHER} refs/heads/main\n${SHA} refs/heads/develop\n`,
			},
		],
	])("reads %s", (_label, files) => {
		expect(resolveCommit({ gitDir: gitDir(files) })).toBe(SHA);
	});

	it.each<[string, Record<string, string>]>([
		["there is no .git", {}],
		["the ref is nowhere", { HEAD: "ref: refs/heads/gone\n" }],
		["HEAD is not a sha", { HEAD: "garbage\n" }],
	])("is empty when %s", (_label, files) => {
		expect(resolveCommit({ gitDir: gitDir(files) })).toBe("");
	});

	it("does not pass off a short or made-up build argument as a commit", () => {
		expect(resolveCommit({ buildArg: "abc123", gitDir: gitDir({}) })).toBe("");
	});
});
