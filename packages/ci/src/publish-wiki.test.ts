import { spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";

const repoRoot = resolveRepoRoot();

// Real clones and pushes outlast the default 5s on a busy machine.
describe("publish-wiki.sh", { timeout: 30_000 }, () => {
	let fixture: string;
	let repo: string;
	let pages: string;
	let wiki: string;
	let gitLog: string;
	let env: Record<string, string>;

	const git = (cwd: string, ...args: string[]) => {
		const result = spawnSync("/usr/bin/git", args, {
			cwd,
			encoding: "utf8",
			env,
		});
		expect(result.status, result.stderr).toBe(0);
		return result.stdout.trim();
	};

	const run = (...args: string[]) => {
		const result = spawnSync("bash", ["scripts/publish-wiki.sh", ...args], {
			cwd: repo,
			encoding: "utf8",
			env: { ...env, PATH: `${join(fixture, "stubs")}:${env.PATH}` },
		});
		return { status: result.status, output: result.stdout + result.stderr };
	};

	const page = (name: string, text: string) =>
		writeFileSync(join(pages, name), text);
	const commitSource = () => {
		git(repo, "add", "-A");
		git(repo, "commit", "-qm", "pages", "--allow-empty");
		return git(repo, "rev-parse", "HEAD");
	};
	const wikiHead = () => git(wiki, "rev-parse", "HEAD");
	const wikiFiles = () =>
		git(wiki, "ls-tree", "-r", "--name-only", "HEAD").split("\n");
	const wikiPage = (name: string) => git(wiki, "show", `HEAD:${name}`);

	// GitHub's wiki exists only once a first page was made by hand.
	const createFirstPage = () => {
		const seed = join(fixture, "seed");
		git(fixture, "clone", "-q", wiki, seed);
		writeFileSync(join(seed, "Home.md"), "Welcome to the wiki\n");
		writeFileSync(join(seed, "Made-on-GitHub.md"), "by hand\n");
		git(seed, "add", "-A");
		git(seed, "commit", "-qm", "Initial Home page");
		git(seed, "push", "-q", "origin", "HEAD");
	};

	beforeEach(() => {
		fixture = mkdtempSync(join(tmpdir(), "wiki-test-"));
		env = {
			PATH: "/usr/bin:/bin",
			HOME: fixture,
			// Without it macOS's git shim finds no cache and takes seconds a call.
			TMPDIR: tmpdir(),
			GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_CONFIG_NOSYSTEM: "1",
			GIT_AUTHOR_NAME: "t",
			GIT_AUTHOR_EMAIL: "t@t",
			GIT_COMMITTER_NAME: "t",
			GIT_COMMITTER_EMAIL: "t@t",
		};

		gitLog = join(fixture, "git.log");
		writeFileSync(gitLog, "");
		mkdirSync(join(fixture, "stubs"));
		const stub = join(fixture, "stubs/git");
		writeFileSync(
			stub,
			`#!/bin/bash\necho "$*" >> "${gitLog}"\nexec /usr/bin/git "$@"\n`,
		);
		chmodSync(stub, 0o755);

		repo = join(fixture, "repo");
		pages = join(repo, "Docs/wiki");
		mkdirSync(pages, { recursive: true });
		cpSync(
			join(repoRoot, "scripts/publish-wiki.sh"),
			join(repo, "scripts/publish-wiki.sh"),
		);
		git(repo, "init", "-q");
		page("Home.md", "home\n");
		page("_Sidebar.md", "sidebar\n");
		page("Area.md", "area\n");
		commitSource();

		wiki = join(fixture, "questlog.wiki.git");
		git(fixture, "init", "-q", "--bare", wiki);
	});

	afterEach(() => rmSync(fixture, { recursive: true, force: true }));

	describe("against a wiki with a first page", () => {
		beforeEach(createFirstPage);

		it("first publishes every page, dropping what the folder lacks", () => {
			const source = commitSource();

			const result = run(wiki);

			expect(result.status, result.output).toBe(0);
			expect(wikiFiles()).toEqual(["Area.md", "Home.md", "_Sidebar.md"]);
			expect(wikiPage("Home.md")).toBe("home");
			expect(git(wiki, "log", "-1", "--format=%s")).toContain(source);
		});

		it("makes no commit when nothing changed", () => {
			run(wiki);
			const published = wikiHead();

			const result = run(wiki);

			expect(result.status, result.output).toBe(0);
			expect(wikiHead()).toBe(published);
		});

		it("removes a deleted page and updates a changed one", () => {
			run(wiki);
			rmSync(join(pages, "Area.md"));
			page("Home.md", "new home\n");

			const result = run(wiki);

			expect(result.status, result.output).toBe(0);
			expect(wikiFiles()).toEqual(["Home.md", "_Sidebar.md"]);
			expect(wikiPage("Home.md")).toBe("new home");
		});

		it("lists what would change in a dry run and pushes nothing", () => {
			const before = wikiHead();

			const result = run("--dry-run", wiki);

			expect(result.status, result.output).toBe(0);
			expect(result.output).toMatch(/^A\s+Area\.md$/m);
			expect(result.output).toMatch(/^M\s+Home\.md$/m);
			expect(result.output).toMatch(/^D\s+Made-on-GitHub\.md$/m);
			expect(result.output).toContain("nothing was pushed");
			expect(wikiHead()).toBe(before);
		});

		it.each([
			["the flag after the URL", () => [wiki, "--dry-run"]],
			["a misspelt flag", () => ["--dryrun", wiki]],
			["no URL", () => ["--dry-run"]],
		])("refuses %s rather than publishing", (_, args) => {
			const before = wikiHead();

			const result = run(...args());

			expect(result.status).toBe(2);
			expect(wikiHead()).toBe(before);
		});

		it.each([
			["the folder is missing", () => rmSync(pages, { recursive: true })],
			["Home.md is missing", () => rmSync(join(pages, "Home.md"))],
		])("refuses before cloning when %s", (_, breakSource) => {
			breakSource();
			const before = wikiHead();

			for (const args of [[wiki], ["--dry-run", wiki]]) {
				writeFileSync(gitLog, "");
				const result = run(...args);

				expect(result.status).toBe(1);
				expect(result.output).toContain("Docs/wiki/Home.md");
				expect(readFileSync(gitLog, "utf8")).not.toMatch(/\bclone\b/);
			}
			expect(wikiHead()).toBe(before);
			expect(wikiFiles()).toEqual(["Home.md", "Made-on-GitHub.md"]);
		});

		it.each([
			[
				"fails part way",
				'/bin/cp "$1" "$2" 2>/dev/null; touch "${@: -1}/Home.md"; exit 1',
			],
			["copies nothing but reports success", "exit 0"],
		])("publishes nothing when the copy %s", (_, body) => {
			const stub = join(fixture, "stubs/cp");
			writeFileSync(stub, `#!/bin/bash\n${body}\n`);
			chmodSync(stub, 0o755);
			const before = wikiHead();

			for (const args of [[wiki], ["--dry-run", wiki]]) {
				const result = run(...args);

				expect(result.status, result.output).toBe(1);
				expect(result.output).toContain("nothing was published");
			}
			expect(wikiHead()).toBe(before);
		});

		it("publishes a page that an ignore rule would skip", () => {
			const ignore = join(fixture, "ignore");
			writeFileSync(ignore, "Area.md\n");
			const config = join(fixture, "gitconfig");
			writeFileSync(config, `[core]\n\texcludesFile = ${ignore}\n`);
			env.GIT_CONFIG_GLOBAL = config;

			const result = run(wiki);

			expect(result.status, result.output).toBe(0);
			expect(wikiFiles()).toContain("Area.md");
		});

		it("publishes page files only", () => {
			page(".DS_Store", "finder\n");
			page("._Home.md", "finder\n");
			page("notes.txt", "scratch\n");

			const result = run(wiki);

			expect(result.status, result.output).toBe(0);
			expect(wikiFiles()).toEqual(["Area.md", "Home.md", "_Sidebar.md"]);
		});

		it("reports a refused push without printing the URL", () => {
			const hook = join(wiki, "hooks/pre-receive");
			writeFileSync(hook, "#!/bin/bash\necho refused-by-test >&2\nexit 1\n");
			chmodSync(hook, 0o755);

			const result = run(wiki);

			expect(result.status).toBe(1);
			expect(result.output).toContain("refused-by-test");
			expect(result.output).not.toContain("questlog.wiki.git");
		});
	});

	it("says to create the first page when the wiki has none", () => {
		const result = run(wiki);

		expect(result.status).toBe(1);
		expect(result.output).toContain("create the first page");
	});

	it.each([
		["a URL carrying a credential", "http://x:hunter2@127.0.0.1:1/q.wiki.git"],
		["a path that doesn't exist", "/nonexistent/hunter2/q.wiki.git"],
	])("shows why cloning failed but never %s", (_, url) => {
		const result = run(url);

		expect(result.status).toBe(1);
		expect(result.output).toContain("create the first page");
		expect(result.output).toContain("fatal:");
		expect(result.output).not.toContain("hunter2");
		// git drops a password itself; only the script's redaction hides the rest.
		expect(result.output).not.toContain("q.wiki.git");
	});
});

describe("Docs/wiki", () => {
	const folder = join(repoRoot, "Docs/wiki");

	it.each(["Home.md", "_Sidebar.md"])(
		"every page link in %s names a page that exists",
		(file) => {
			const text = readFileSync(join(folder, file), "utf8");
			const markdown = [...text.matchAll(/\]\(([^)\s]+)/g)].map(
				(m) => m[1] ?? "",
			);
			// GitHub's own form: [[Page]] or [[text|Page]].
			const wikiStyle = [...text.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) =>
				((m[1] ?? "").split("|").pop() ?? "").trim().replaceAll(" ", "-"),
			);
			const targets = [...markdown, ...wikiStyle]
				.filter((target) => !/^(https?:|mailto:|#)/.test(target))
				.map((target) => target.split("#")[0] ?? "");

			expect(targets.length).toBeGreaterThan(0);
			expect(
				targets.filter((name) => !existsSync(join(folder, `${name}.md`))),
			).toEqual([]);
		},
	);

	it("is flat", () => {
		const nested = readdirSync(folder, { withFileTypes: true }).filter(
			(entry) => !entry.isFile(),
		);

		expect(nested).toEqual([]);
	});
});
