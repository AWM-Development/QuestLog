import { execFileSync, spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runFoldChangelog } from "./fold-changelog.js";

const CHANGELOG = `# Changelog

---

## [Unreleased]

### Added — T-001

- Already here.

## [1.0.0] - 2026-01-01

- Old release.
`;

const entry = (id: string, kind = "Added") =>
	`### ${kind} — ${id}\n\n- Entry for ${id}.\n`;

describe("runFoldChangelog", () => {
	let repoRoot = "";
	const dir = () => join(repoRoot, "Docs/changelog.d");
	const add = (name: string, content: string) =>
		writeFileSync(join(dir(), name), content);
	const changelog = () => readFileSync(join(repoRoot, "CHANGELOG.md"), "utf-8");
	const fold = (dryRun = false, version = "1.1.0") =>
		runFoldChangelog({ repoRoot, version, date: "2026-02-03", dryRun });

	beforeEach(() => {
		repoRoot = mkdtempSync(join(tmpdir(), "fold-changelog-"));
		mkdirSync(dir(), { recursive: true });
		writeFileSync(join(repoRoot, "CHANGELOG.md"), CHANGELOG);
		add("README.md", "# Rules\n");
	});

	afterEach(() => {
		rmSync(repoRoot, { recursive: true, force: true });
	});

	it("folds in ticket order, ahead of the existing Unreleased entries, and deletes the fragments", () => {
		add("T-100.md", entry("T-100"));
		add("tidy-docs.md", entry("tidy-docs", "Changed"));
		add("T-99.md", `${entry("T-99")}\n${entry("T-99", "Fixed")}`);
		add("T-57a.md", entry("T-57a"));

		const result = fold();

		expect(result.ok).toBe(true);
		expect(changelog()).toBe(`# Changelog

---

## [Unreleased]

## [1.1.0] - 2026-02-03

### Added — T-57a

- Entry for T-57a.

### Added — T-99

- Entry for T-99.

### Fixed — T-99

- Entry for T-99.

### Added — T-100

- Entry for T-100.

### Changed — tidy-docs

- Entry for tidy-docs.

### Added — T-001

- Already here.

## [1.0.0] - 2026-01-01

- Old release.
`);
		expect(existsSync(join(dir(), "T-99.md"))).toBe(false);
		expect(existsSync(join(dir(), "tidy-docs.md"))).toBe(false);
		expect(existsSync(join(dir(), "README.md"))).toBe(true);
	});

	it("prints the result on a dry run and changes nothing", () => {
		add("T-002.md", entry("T-002"));

		const result = fold(true);

		expect(result.ok).toBe(true);
		expect(result.output).toContain("## [1.1.0] - 2026-02-03");
		expect(result.output).toContain("- Entry for T-002.");
		expect(changelog()).toBe(CHANGELOG);
		expect(existsSync(join(dir(), "T-002.md"))).toBe(true);
	});

	it("cuts what is under Unreleased when there are no fragments", () => {
		rmSync(dir(), { recursive: true });

		expect(fold().ok).toBe(true);

		expect(changelog()).toContain(
			"## [Unreleased]\n\n## [1.1.0] - 2026-02-03\n\n### Added — T-001\n",
		);
	});

	it("does nothing with no fragments and nothing under Unreleased", () => {
		const released =
			"# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n";
		writeFileSync(join(repoRoot, "CHANGELOG.md"), released);

		expect(fold().ok).toBe(true);
		expect(changelog()).toBe(released);
	});

	it("names the fragments an earlier run folded but didn't delete", () => {
		add("T-002.md", entry("T-002"));
		fold();
		const folded = changelog();
		add("T-002.md", entry("T-002"));
		add("T-003.md", entry("T-003"));

		for (const version of ["1.1.0", "1.2.0"]) {
			const result = fold(false, version);
			expect(result.ok).toBe(false);
			expect(result.output).toContain("Docs/changelog.d/T-002.md");
			expect(result.output).not.toContain("T-003");
		}
		expect(changelog()).toBe(folded);
		expect(existsSync(join(dir(), "T-003.md"))).toBe(true);
	});

	it("ignores heading lines inside a code fence", () => {
		add(
			"T-002.md",
			`${entry("T-002")}\n\`\`\`bash\n# a comment\n## [9.9.9]\n\`\`\`\n`,
		);

		expect(fold().ok).toBe(true);
		expect(changelog()).toContain("# a comment");
	});

	it.each([
		["T-003.md", ""],
		["T-003.md", "- No heading.\n"],
		["T-003.md", entry("T-004")],
		["T-003.md", "### Added — T-003\n"],
		["T-003.md", `${entry("T-003")}\n## [9.9.9]\n`],
		["T-003.md", `${entry("T-003")}\n\`\`\`\nunclosed\n`],
		["T-003.md", "### Improved — T-003\n\n- Unknown kind.\n"],
		["T-003 copy.md", entry("T-003")],
		["T-003.txt", entry("T-003")],
	])("refuses %s holding %j by name and writes nothing", (name, content) => {
		add("T-002.md", entry("T-002"));
		add(name, content);

		const result = fold();

		expect(result.ok).toBe(false);
		expect(result.output).toContain(`Docs/changelog.d/${name}`);
		expect(changelog()).toBe(CHANGELOG);
		expect(existsSync(join(dir(), "T-002.md"))).toBe(true);
	});

	it("refuses a version that isn't X.Y.Z or is already in the changelog", () => {
		add("T-002.md", entry("T-002"));

		expect(fold(false, "next").ok).toBe(false);
		expect(fold(false, "1.0.0").ok).toBe(false);
		expect(changelog()).toBe(CHANGELOG);
	});

	it("runs through the wrapper script from outside this repo", () => {
		execFileSync("git", ["init", "-q"], { cwd: repoRoot });
		add("T-002.md", entry("T-002"));

		const result = spawnSync(
			resolve(__dirname, "../../../scripts/fold-changelog.sh"),
			["1.1.0", "--dry-run"],
			{
				cwd: repoRoot,
				encoding: "utf-8",
				env: { ...process.env, GUARD_REPO_ROOT: repoRoot },
			},
		);

		expect(result.status).toBe(0);
		expect(result.stdout).toContain("- Entry for T-002.");
	}, 30_000);
});
