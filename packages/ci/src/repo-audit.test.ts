import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRepoRoot } from "./guard-utils.js";
import { gitFixture } from "./test-helpers.js";

const SCRIPT = join(resolveRepoRoot(), "scripts/repo-audit.sh");

let repo: ReturnType<typeof gitFixture>;
let dir: string;
let side: string;

const git = (...args: string[]) =>
	execFileSync(
		"git",
		["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
		{ cwd: dir, encoding: "utf-8", stdio: "pipe" },
	).trim();

const write = (path: string, content = "x") => {
	mkdirSync(dirname(join(dir, path)), { recursive: true });
	writeFileSync(join(dir, path), content);
};
const has = (path: string) => existsSync(join(dir, path));

/** Runs the audit with a `gh` that prints `pulls[branch]`, or fails when offline. */
function audit(
	args: string[] = [],
	{ pulls = {} as Record<string, string>, offline = false, cwd = dir } = {},
) {
	const cases = Object.entries(pulls)
		.map(([branch, line]) => `*":${branch}"*) echo "${line}" ;;`)
		.join("\n");
	const gh = join(side, "bin/gh");
	writeFileSync(
		gh,
		offline
			? "#!/bin/bash\nexit 1\n"
			: `#!/bin/bash\ncase "$*" in\n${cases}\n*) ;;\nesac\n`,
	);
	chmodSync(gh, 0o755);
	const result = spawnSync("bash", [SCRIPT, ...args], {
		cwd,
		encoding: "utf-8",
		env: { PATH: `${join(side, "bin")}:/usr/bin:/bin`, HOME: side },
	});
	return { ...result, out: result.stdout };
}

/** The finding that names `text`, as one block. */
const finding = (out: string, text: string) =>
	out.split(/\n(?=\d+\. |## )/).find((block) => block.includes(text)) ?? "";

beforeEach(() => {
	repo = gitFixture();
	dir = realpathSync(repo.dir);
	side = realpathSync(mkdtempSync(join(tmpdir(), "audit-side-")));
	mkdirSync(join(side, "bin"));
	repo.commit({
		".gitignore": "dist/\n.turbo/\ntmp/\n",
		"apps/web/src/index.ts": "x",
		"packages/core/src/index.ts": "x",
	});
});

afterEach(() => {
	repo.remove();
	rmSync(side, { recursive: true, force: true });
});

describe("build folders", () => {
	const IGNORED = [
		".turbo",
		"dist",
		"apps/web/.turbo",
		"apps/web/dist",
		"packages/core/.turbo",
	];

	beforeEach(() => {
		for (const folder of IGNORED) write(`${folder}/out.js`);
		// Tracked despite the ignore rule.
		write("packages/core/dist/kept.js");
		write("packages/core/dist/built.js");
		git("add", "-f", "packages/core/dist/kept.js");
		git("commit", "-qm", "kept");
	});

	it("reports each one and removes nothing without --clean", () => {
		const { status, out } = audit();

		expect(status).toBe(0);
		for (const folder of IGNORED) {
			expect(finding(out, `\`${folder}/\``)).toMatch(/\d+ KB/);
			expect(has(`${folder}/out.js`)).toBe(true);
		}
		expect(out).toMatch(/\| \d+ \| `apps\/web\/dist\/` \| remove \|/);
	});

	it("removes only the ignored ones with --clean", () => {
		const { status, out } = audit(["--clean"]);

		expect(status).toBe(0);
		for (const folder of IGNORED) expect(has(folder)).toBe(false);
		expect(has("packages/core/dist/kept.js")).toBe(true);
		expect(has("packages/core/dist/built.js")).toBe(true);
		expect(finding(out, "`packages/core/dist/`")).toContain("tracked");
		expect(has("apps/web/src/index.ts")).toBe(true);
		expect(git("status", "--porcelain")).toBe("");
	});

	it("keeps a folder git does not ignore", () => {
		repo.commit({ ".gitignore": ".turbo/\ntmp/\n" });

		audit(["--clean"]);

		expect(has("apps/web/dist/out.js")).toBe(true);
		expect(has("apps/web/.turbo")).toBe(false);
	});

	it("keeps a folder holding a file git does not ignore", () => {
		repo.commit({ ".gitignore": "dist/*\n!dist/keep.txt\n.turbo/\ntmp/\n" });
		write("dist/keep.txt");

		const { out } = audit(["--clean"]);

		expect(has("dist/keep.txt")).toBe(true);
		expect(finding(out, "`dist/`")).toContain("not ignore");
	});

	it("leaves the folders of a nested checkout alone", () => {
		write("apps/x/dist/committed.js");
		git("init", "-q", "apps/x");
		git("-C", "apps/x", "add", "-f", "dist/committed.js");
		git("-C", "apps/x", "commit", "-qm", "c");

		const { out } = audit(["--clean"]);

		expect(has("apps/x/dist/committed.js")).toBe(true);
		expect(finding(out, "`apps/x/dist/`")).toContain("another git checkout");
	});

	it("keeps a folder with a checkout inside it", () => {
		git("init", "-q", "dist/vendored");

		audit(["--clean"]);

		expect(has("dist/vendored/.git")).toBe(true);
	});

	it("never follows a symlink out of the repo", () => {
		const outside = join(side, "outside");
		for (const path of ["dist/a.js", "pkg/dist/b.js"]) {
			mkdirSync(dirname(join(outside, path)), { recursive: true });
			writeFileSync(join(outside, path), "x");
		}
		rmSync(join(dir, "dist"), { recursive: true });
		symlinkSync(join(outside, "dist"), join(dir, "dist"));
		symlinkSync(join(outside, "pkg"), join(dir, "packages/linked"));
		symlinkSync(outside, join(dir, "apps/web/dist/link"));

		expect(audit(["--clean"]).status).toBe(0);

		expect(existsSync(join(outside, "dist/a.js"))).toBe(true);
		expect(existsSync(join(outside, "pkg/dist/b.js"))).toBe(true);
	});

	it("audits the repo holding the current directory", () => {
		audit(["--clean"], { cwd: join(dir, "apps/web/src") });

		expect(has("apps/web/dist")).toBe(false);
	});

	it.each([[["--force"]], [["--clean", "extra"]]])(
		"refuses %j and removes nothing",
		(args) => {
			expect(audit(args).status).not.toBe(0);
			expect(has("dist/out.js")).toBe(true);
		},
	);
});

describe("worktrees", () => {
	/** A worktree under tmp/worktrees with its own commit, pushed unless told not to. */
	function lane(name: string, { commit = true, push = true } = {}) {
		const path = join(dir, "tmp/worktrees", name);
		git("worktree", "add", "-q", "--no-track", path, "-b", name, "develop");
		if (commit) {
			git("-C", path, "commit", "-qm", name, "--allow-empty");
		}
		if (push) git("push", "-q", "origin", name);
		return git("rev-parse", name);
	}
	const merged = (sha: string) => `closed true ${sha} develop`;
	const reap = (name: string) => `bash scripts/reap-worktree.sh ${name}`;

	beforeEach(() => {
		const origin = join(side, "origin.git");
		execFileSync("git", ["init", "-q", "--bare", origin]);
		git("branch", "-M", "develop");
		git("remote", "add", "origin", origin);
		git("push", "-q", "origin", "develop");
	});

	it("calls a squash-merged branch stale and prints how to reap it", () => {
		const sha = lane("T-1");

		const { out } = audit(["--clean"], { pulls: { "T-1": merged(sha) } });

		expect(finding(out, "tmp/worktrees/T-1")).toContain("stale");
		expect(finding(out, "tmp/worktrees/T-1")).toContain(reap("T-1"));
		expect(has("tmp/worktrees/T-1/.gitignore")).toBe(true);
	});

	it("reports the disk usage of each worktree", () => {
		const sha = lane("T-1");
		lane("T-2");
		for (const name of ["T-1", "T-2"]) {
			write(`tmp/worktrees/${name}/big.bin`, "x".repeat(512 * 1024));
		}

		const { out } = audit([], { pulls: { "T-1": merged(sha) } });

		for (const name of ["T-1", "T-2"]) {
			const size = finding(out, `tmp/worktrees/${name}`).match(/(\d+) KB/);
			expect(Number(size?.[1])).toBeGreaterThanOrEqual(512);
		}
	});

	it("leaves a branch in use while it has an open PR", () => {
		const sha = lane("T-7");

		const { out } = audit([], {
			pulls: { "T-7": `${merged(sha)}\nopen false ${sha} develop` },
		});

		expect(finding(out, "tmp/worktrees/T-7")).toContain("open PR");
		expect(out).not.toContain(reap("T-7"));
	});

	it("does not count a PR merged into another branch", () => {
		const sha = lane("T-8");

		const { out } = audit([], {
			pulls: { "T-8": `closed true ${sha} main` },
		});

		expect(finding(out, "tmp/worktrees/T-8")).toContain("in use");
		expect(out).not.toContain(reap("T-8"));
	});

	it("calls a branch deleted from the remote stale", () => {
		lane("T-2");
		git("push", "-q", "origin", "--delete", "T-2");

		const { out } = audit([], {
			pulls: { "T-2": "closed false 0000 develop" },
		});

		expect(finding(out, "tmp/worktrees/T-2")).toContain(reap("T-2"));
	});

	it.each([
		["a lane that has just started", { commit: false, push: false }],
		["a pushed branch with no commits of its own", { commit: false }],
		["a branch never pushed", { push: false }],
		["a branch with work in progress", {}],
	])("leaves %s in use", (_, options) => {
		lane("T-3", options);

		const { out } = audit();

		expect(finding(out, "tmp/worktrees/T-3")).toContain("in use");
		expect(out).not.toContain(reap("T-3"));
	});

	it("leaves a branch in use when it has commits past its merged PR", () => {
		const sha = lane("T-4");
		git(
			"-C",
			join(dir, "tmp/worktrees/T-4"),
			"commit",
			"-qm",
			"more",
			"--allow-empty",
		);

		const { out } = audit([], { pulls: { "T-4": merged(sha) } });

		expect(finding(out, "tmp/worktrees/T-4")).toContain("in use");
		expect(out).not.toContain(reap("T-4"));
	});

	it("says unknown, never stale, when GitHub can't be reached", () => {
		lane("T-5");
		git("push", "-q", "origin", "--delete", "T-5");

		const { status, out } = audit([], { offline: true });

		expect(status).toBe(0);
		expect(finding(out, "tmp/worktrees/T-5")).toContain("unknown");
		expect(out).not.toContain(reap("T-5"));
	});

	it("says unknown when the remote can't be reached", () => {
		lane("T-6");
		git("remote", "set-url", "origin", join(side, "missing.git"));

		const { out } = audit();

		expect(finding(out, "tmp/worktrees/T-6")).toContain("unknown");
		expect(out).not.toContain(reap("T-6"));
	});
});

describe("tracked generated files", () => {
	const reports = "Docs/tickets/cost-reports";

	it("keeps cost reports until backfilled and says ingestion is not wired", () => {
		repo.commit({
			[`${reports}/T-1.usage.json`]: "{}",
			[`${reports}/T-2.usage.json`]: "{}",
		});

		const { out } = audit(["--clean"]);
		const block = finding(out, reports);

		expect(block).toContain("2 files");
		expect(block).toContain("not wired");
		expect(out).toMatch(/cost-reports\/.*\| keep-until-backfilled \|/);
		expect(has(`${reports}/T-1.usage.json`)).toBe(true);
	});

	it("says where ingestion is wired in", () => {
		repo.commit({
			"Docs/tickets/EXECUTOR_ROUTINE.md":
				"pnpm --filter @questlog/observability run ingest -- a b\n",
		});

		const block = finding(audit().out, reports);

		expect(block).toContain("Docs/tickets/EXECUTOR_ROUTINE.md");
		expect(block).not.toContain("not wired");
	});

	it("lists another folder holding more than 50 json files", () => {
		const many = (folder: string, count: number) =>
			Object.fromEntries(
				Array.from({ length: count }, (_, i) => [`${folder}/${i}.json`, "{}"]),
			);
		repo.commit({ ...many("data/big", 51), ...many("data/small", 50) });

		const { out } = audit();

		expect(finding(out, "`data/big/`")).toContain("51");
		expect(out).not.toContain("data/small");
	});
});
