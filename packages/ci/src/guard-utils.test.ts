import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	gitChangedFiles,
	gitLinkedPaths,
	readFileAtRef,
	readRepoFile,
	resolveRepoRoot,
} from "./guard-utils.js";

describe("resolveRepoRoot", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("returns the repo named by GUARD_REPO_ROOT, not the one it runs in", () => {
		const target = mkdtempSync(join(tmpdir(), "guard-target-"));
		try {
			execFileSync("git", ["init", "-q"], { cwd: target });
			vi.stubEnv("GUARD_REPO_ROOT", target);
			expect(resolveRepoRoot()).toBe(realpathSync(target));
		} finally {
			rmSync(target, { recursive: true, force: true });
		}
	});

	it("returns this repo's real root", () => {
		const root = resolveRepoRoot();
		expect(existsSync(join(root, "pnpm-workspace.yaml"))).toBe(true);
	});
});

describe("readRepoFile", () => {
	let dir = "";
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: dir, stdio: "pipe" },
		);
	const repo = (files: Record<string, string>, links: string[][] = []) => {
		dir = mkdtempSync(join(tmpdir(), "guard-utils-test-"));
		git("init", "-q");
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), content);
		}
		for (const [target, path] of links) {
			symlinkSync(target as string, join(dir, path as string));
		}
		git("add", "-A");
		git("commit", "-qm", "c");
		return dir;
	};

	it("reads a file's content relative to repoRoot", () => {
		expect(
			readRepoFile(repo({ "sub/file.txt": "hello" }), "sub/file.txt"),
		).toBe("hello");
	});

	it("returns null for a file that doesn't exist", () => {
		expect(readRepoFile(repo({ a: "a" }), "nope.txt")).toBeNull();
	});

	it("reads the committed content, whatever the checkout converted it to", () => {
		repo({
			".gitattributes": "*.sql working-tree-encoding=UTF-16LE\n",
		});
		writeFileSync(
			join(dir, "a.sql"),
			Buffer.from("DROP TABLE t;\n", "utf16le"),
		);
		git("add", "-A");
		git("commit", "-qm", "sql");
		expect(readRepoFile(dir, "a.sql")).toBe("DROP TABLE t;\n");
	});

	it("follows a symlink inside the repo", () => {
		repo({ "real.txt": "hello" }, [["real.txt", "link.txt"]]);
		expect(readRepoFile(dir, "link.txt")).toBe("hello");
	});
});

describe("submodules and symlinks", () => {
	let dir = "";
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: dir, stdio: "pipe" },
		);
	const gitlink = (sha: string) =>
		git("update-index", "--add", "--cacheinfo", `160000,${sha},vendor`);

	it("are reported even when .gitmodules asks git diff to ignore them", () => {
		dir = mkdtempSync(join(tmpdir(), "guard-utils-test-"));
		git("init", "-q");
		writeFileSync(
			join(dir, ".gitmodules"),
			'[submodule "vendor"]\n\tpath = vendor\n\turl = ./x\n\tignore = all\n',
		);
		git("add", ".gitmodules");
		gitlink("1".repeat(40));
		git("commit", "-qm", "base");
		git("branch", "base");
		gitlink("2".repeat(40));
		symlinkSync(".gitmodules", join(dir, "link"));
		git("add", "link");
		git("commit", "-qm", "head");

		expect(gitChangedFiles(dir, "base").map((f) => f.path)).toEqual([
			"link",
			"vendor",
		]);
		expect(gitLinkedPaths(dir, "base")).toEqual(["link", "vendor"]);
	});
});

describe("guard CLIs run through a symlinked path", { timeout: 30_000 }, () => {
	let dir = "";
	afterEach(() => rmSync(dir, { recursive: true, force: true }));

	it.each([
		["gate-guard", ["HEAD", "chore/x"], "Gate guard passed"],
		["scope-guard", ["HEAD", "chore/x", "develop"], "Scope guard passed"],
		["report-guard", ["HEAD", "chore/x"], "Report guard passed"],
		["red-check-guard", ["HEAD", "chore/x"], "Red-check passed"],
		["human-list-guard", ["HEAD", "main"], "Human-list guard passed"],
	])("%s runs", (name, args, expected) => {
		dir = mkdtempSync(join(tmpdir(), "guard-link-"));
		symlinkSync(resolve(__dirname, ".."), join(dir, "ci"));
		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[join(dir, "ci/src", `${name}.ts`), ...args],
			{ encoding: "utf-8" },
		);
		expect(result.stdout).toContain(expected);
	});
});

describe("gitChangedFiles", () => {
	let dir: string | undefined;

	afterEach(() => {
		if (dir) rmSync(dir, { recursive: true, force: true });
		dir = undefined;
	});

	/** A throwaway repo with a base commit and a second commit that adds, modifies, and removes a file — enough to exercise all three statuses gitChangedFiles maps. */
	function makeRepoWithDiff(): string {
		const root = mkdtempSync(join(tmpdir(), "guard-utils-git-test-"));
		const git = (...args: string[]) =>
			execFileSync("git", args, { cwd: root, encoding: "utf-8" });
		git("init", "-q");
		git("config", "user.email", "test@example.com");
		git("config", "user.name", "Test");
		writeFileSync(join(root, "kept.txt"), "kept");
		writeFileSync(join(root, "removed.txt"), "gone soon");
		git("add", ".");
		git("commit", "-q", "-m", "base");

		writeFileSync(join(root, "added.txt"), "new");
		writeFileSync(join(root, "kept.txt"), "kept, edited");
		rmSync(join(root, "removed.txt"));
		git("add", "-A");
		git("commit", "-q", "-m", "second");

		return root;
	}

	it("maps git diff --name-status into {path, status}[] against a base ref", () => {
		dir = makeRepoWithDiff();
		const changed = gitChangedFiles(dir, "HEAD~1").sort((a, b) =>
			a.path.localeCompare(b.path),
		);
		expect(changed).toEqual([
			{ path: "added.txt", status: "added" },
			{ path: "kept.txt", status: "modified" },
			{ path: "removed.txt", status: "deleted" },
		]);
	});
});

describe("readFileAtRef", () => {
	it("returns the file at that ref, or null if it wasn't there", () => {
		const root = resolveRepoRoot();
		expect(readFileAtRef(root, "HEAD", "package.json")).toContain("questlog");
		expect(readFileAtRef(root, "HEAD", "nope.txt")).toBeNull();
	});

	it("throws on a git that hangs, rather than call the file missing", () => {
		const bin = mkdtempSync(join(tmpdir(), "guard-hung-"));
		try {
			writeFileSync(join(bin, "git"), "#!/bin/sh\nexec sleep 30\n", {
				mode: 0o755,
			});
			vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
			expect(() => readFileAtRef(bin, "HEAD", "package.json", 500)).toThrow(
				/ETIMEDOUT/,
			);
		} finally {
			vi.unstubAllEnvs();
			rmSync(bin, { recursive: true, force: true });
		}
	});
});
