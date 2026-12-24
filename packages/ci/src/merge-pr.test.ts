import { execFileSync, spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type CheckRun,
	EXPECTED_CHECKS,
	type MergeDeps,
	type PullRequest,
	REPO,
	mergePr,
	runCli,
} from "./merge-pr.js";

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);

const pull = (overrides: Partial<PullRequest> = {}): PullRequest => ({
	state: "open",
	draft: false,
	base: { ref: "develop", repo: { full_name: REPO } },
	head: { sha: SHA, ref: "feat/x", repo: { full_name: REPO } },
	labels: [],
	...overrides,
});

let nextId = 1;
const check = (
	name: string,
	conclusion: string | null = "success",
	status = "completed",
): CheckRun => ({
	id: nextId++,
	name,
	status,
	conclusion,
	app: { slug: "github-actions" },
});
const green = () => EXPECTED_CHECKS.map((name) => check(name));
const [FIRST, ...REST] = EXPECTED_CHECKS as [string, ...string[]];

function deps(overrides: Partial<MergeDeps> = {}) {
	const runs = green();
	return {
		pullRequest: vi.fn(() => pull()),
		checkRuns: vi.fn(() => runs),
		trialsPassed: vi.fn((): unknown => true),
		humanListGuard: vi.fn(() => ({ ok: true, output: "passed" })),
		merge: vi.fn(() => ({ merged: true, sha: "c0ffee" })),
		sleep: vi.fn(async () => {}),
		...overrides,
	};
}

const run = (d: MergeDeps) => mergePr(SHA, d, { attempts: 3, intervalMs: 1 });

async function refusal(overrides: Partial<MergeDeps>) {
	const d = deps(overrides);
	const result = await run(d);
	expect(d.merge).not.toHaveBeenCalled();
	return { code: result.code, text: result.messages.join("\n") };
}

describe("mergePr", () => {
	it("merges with the reviewed commit when everything holds", async () => {
		const d = deps();
		const result = await run(d);
		expect(result.code).toBe(0);
		expect(result.messages.join()).toContain("c0ffee");
		expect(d.merge).toHaveBeenCalledWith(SHA);
	});

	it.each<[string, Partial<PullRequest>, string]>([
		["a closed PR", { state: "closed" }, "not open"],
		["a draft", { draft: true }, "draft"],
		[
			"base main",
			{ base: { ref: "main", repo: { full_name: REPO } } },
			'targets "main"',
		],
		[
			"a moved head",
			{ head: { sha: OTHER, ref: "feat/x", repo: { full_name: REPO } } },
			`not the reviewed commit ${SHA}`,
		],
		[
			"a fork",
			{ head: { sha: SHA, ref: "feat/x", repo: { full_name: "x/y" } } },
			"fork",
		],
		[
			"a deleted head repo",
			{ head: { sha: SHA, ref: "feat/x", repo: null } },
			"fork",
		],
	])("refuses %s", async (_label, change, message) => {
		const { code, text } = await refusal({ pullRequest: () => pull(change) });
		expect(code).toBe(1);
		expect(text).toContain(message);
	});

	it.each([[false], ["true"], [undefined]])(
		"refuses while trialsPassed is %j",
		async (value) => {
			const { code, text } = await refusal({ trialsPassed: () => value });
			expect(code).toBe(1);
			expect(text).toContain("trialsPassed");
		},
	);

	it("refuses when the must-approve guard does not pass", async () => {
		const { code, text } = await refusal({
			humanListGuard: () => ({ ok: false, output: "factory-controls: x" }),
		});
		expect(code).toBe(1);
		expect(text).toContain("must-approve");
		expect(text).toContain("factory-controls: x");
	});

	it.each(["failure", "cancelled", "skipped", "neutral", "timed_out"])(
		"refuses an expected check that ended %s",
		async (conclusion) => {
			const runs = [check(FIRST, conclusion), ...REST.map((n) => check(n))];
			const { code, text } = await refusal({ checkRuns: () => runs });
			expect(code).toBe(1);
			expect(text).toContain(FIRST);
		},
	);

	it("refuses a failed check that is not on the expected list", async () => {
		const runs = [...green(), check("Extra", "failure")];
		const { code, text } = await refusal({ checkRuns: () => runs });
		expect(code).toBe(1);
		expect(text).toContain("Extra");
	});

	it("exits 3 when an expected check never shows up", async () => {
		const runs = REST.map((n) => check(n));
		const d = deps({ checkRuns: vi.fn(() => runs) });
		const result = await run(d);
		expect(result.code).toBe(3);
		expect(result.messages.join()).toContain(FIRST);
		expect(d.checkRuns).toHaveBeenCalledTimes(3);
		expect(d.merge).not.toHaveBeenCalled();
	});

	it("exits 3 when a check is still running at the limit", async () => {
		const runs = [...green(), check("Extra", null, "in_progress")];
		const { code } = await refusal({ checkRuns: () => runs });
		expect(code).toBe(3);
	});

	it("ignores checks from other apps, which can't stand in for CI's", async () => {
		const runs = green().map((r) => ({ ...r, app: { slug: "other" } }));
		const { code } = await refusal({ checkRuns: () => runs });
		expect(code).toBe(3);
	});

	it("waits for running checks, then merges", async () => {
		const running = [
			check(FIRST, null, "queued"),
			...REST.map((n) => check(n)),
		];
		const done = green();
		const checkRuns = vi.fn(() => done).mockReturnValueOnce(running);
		const d = deps({ checkRuns });
		expect((await run(d)).code).toBe(0);
		expect(d.sleep).toHaveBeenCalledOnce();
	});

	it("counts the latest run of a check that ran twice", async () => {
		const failedThenPassed = [check(FIRST, "failure"), ...green()].reverse();
		expect((await run(deps({ checkRuns: () => failedThenPassed }))).code).toBe(
			0,
		);
		const passedThenFailed = [...green(), check(FIRST, "failure")];
		const { code } = await refusal({ checkRuns: () => passedThenFailed });
		expect(code).toBe(1);
	});

	it("refuses if the PR changes while it waits", async () => {
		const pullRequest = vi
			.fn(() => pull({ base: { ref: "main", repo: { full_name: REPO } } }))
			.mockReturnValueOnce(pull());
		const { code, text } = await refusal({ pullRequest });
		expect(code).toBe(1);
		expect(text).toContain('targets "main"');
	});

	it("refuses if a check is re-run while the guard runs", async () => {
		const done = green();
		const rerun = [...done, check(FIRST, null, "queued")];
		const checkRuns = vi.fn(() => rerun).mockReturnValueOnce(done);
		const { code } = await refusal({ checkRuns });
		expect(code).toBe(3);
	});

	it("fails when GitHub does not report the merge", async () => {
		const result = await run(
			deps({ merge: () => ({ merged: false, sha: "" }) }),
		);
		expect(result.code).toBe(1);
	});
});

describe("EXPECTED_CHECKS", () => {
	it("names every job CI runs on a PR", () => {
		const root = resolve(__dirname, "../../..");
		const names = ["ci.yml", "human-list.yml"].flatMap((file) => {
			const yml = readFileSync(join(root, ".github/workflows", file), "utf-8");
			const jobs = yml.slice(yml.indexOf("\njobs:"));
			return [...jobs.matchAll(/^ {4}name: (.+)$/gm)].map((m) => m[1]);
		});
		expect([...EXPECTED_CHECKS].sort()).toEqual(names.sort());
	});
});

// The real gh calls and checkouts, against a fixture repo and a stub `gh`.
describe("merge-pr entry points", { timeout: 30_000 }, () => {
	const root = resolve(__dirname, "../../..");
	const dirs: string[] = [];
	afterEach(() => {
		vi.unstubAllEnvs();
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
	});

	function write(path: string, content: string, mode = 0o644) {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, content);
		chmodSync(path, mode);
	}

	function fixture({ guard = "✅ Human-list guard passed." } = {}) {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "merge-pr-")));
		dirs.push(dir);
		const origin = join(dir, "origin");
		const git = (cwd: string, ...args: string[]) =>
			execFileSync(
				"git",
				["-c", "user.name=t", "-c", "user.email=t@t", ...args],
				{ cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
			).trim();
		mkdirSync(origin);
		git(origin, "init", "-q", "-b", "develop");
		write(join(origin, "Docs/tickets/budget.json"), '{ "trialsPassed": true }');
		write(join(origin, "scripts/ci-run.sh"), `echo "${guard}"\n`, 0o755);
		write(
			join(origin, "packages/ci/node_modules/.bin/tsx"),
			'#!/bin/bash\necho "tsx $*"\nexit 3\n',
			0o755,
		);
		git(origin, "add", "-A", "-f");
		git(origin, "commit", "-qm", "base");
		git(origin, "checkout", "-qb", "feat/x");
		git(origin, "commit", "-qm", "change", "--allow-empty");
		const sha = git(origin, "rev-parse", "HEAD");
		git(origin, "update-ref", "refs/pull/7/head", sha);
		git(origin, "checkout", "-q", "develop");

		const work = join(dir, "work");
		mkdirSync(work);
		git(dir, "clone", "-q", origin, join(work, "develop"));

		const bin = join(dir, "bin");
		const calls = join(dir, "calls");
		const pr = JSON.stringify(
			pull({ head: { sha, ref: "feat/x", repo: { full_name: REPO } } }),
		);
		const runs = green()
			.map((r) => JSON.stringify(r))
			.join("\n");
		write(join(dir, "pr.json"), pr);
		write(join(dir, "runs.json"), runs);
		write(
			join(bin, "gh"),
			`#!/bin/bash
echo "$*" >> "${calls}"
case "$*" in
  *"--method PUT"*) echo '{"merged":true,"sha":"c0ffee"}' ;;
  *check-runs*) cat "${dir}/runs.json" ;;
  *) cat "${dir}/pr.json" ;;
esac
`,
			0o755,
		);
		write(join(bin, "pnpm"), "#!/bin/bash\nexit 0\n", 0o755);
		vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
		return { dir, work, sha, calls: () => readFileSync(calls, "utf-8") };
	}

	it("merges through gh with the head pinned to the reviewed commit", async () => {
		const { work, sha, calls } = fixture();
		const result = await runCli(["7", sha, work]);
		expect(result).toEqual({ code: 0, messages: [expect.any(String)] });
		expect(calls()).toContain(
			`api --method PUT repos/${REPO}/pulls/7/merge -f sha=${sha} -f merge_method=squash`,
		);
	});

	it("does not take a guard that exits 0 without saying it passed", async () => {
		const { work, sha, calls } = fixture({ guard: "No projects matched" });
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(calls()).not.toContain("PUT");
	});

	it.each([
		[["7", "abc123", "/tmp"]],
		[["x", SHA, "/tmp"]],
		[["7", SHA]],
		[["7", SHA, "/tmp", "--force"]],
	])("rejects the arguments %j", async (args) => {
		await expect(runCli(args)).rejects.toThrow("Usage");
	});

	it("merge-pr.sh runs develop's copy, keeps its exit code and cleans up", () => {
		const { dir, work } = fixture();
		const scratch = join(dir, "scratch");
		mkdirSync(scratch);
		const clone = join(work, "develop");
		// Piped in, as the reviewer runs it.
		const result = spawnSync("bash", ["-s", "--", "7", SHA], {
			cwd: clone,
			input: readFileSync(join(root, "scripts/merge-pr.sh"), "utf-8"),
			encoding: "utf-8",
			env: { ...process.env, TMPDIR: scratch },
		});
		expect(result.status).toBe(3);
		expect(result.stdout).toMatch(
			new RegExp(`/develop/packages/ci/src/merge-pr.ts 7 ${SHA} `),
		);
		expect(readdirSync(scratch)).toEqual([]);
		expect(
			execFileSync("git", ["worktree", "list"], {
				cwd: clone,
				encoding: "utf-8",
			})
				.trim()
				.split("\n"),
		).toHaveLength(1);
	});
});
