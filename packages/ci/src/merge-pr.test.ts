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
import { countedVerdict, verdict } from "./test-helpers.js";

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

const check = (
	name: string,
	conclusion: string | null = "success",
	status = "completed",
): CheckRun => ({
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
		reviewGap: vi.fn((): string | null => null),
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
	it.each(["no review", "review failed", "review of an older commit"])(
		"refuses a PR with %s",
		async (gap) => {
			const { code, text } = await refusal({ reviewGap: () => gap });
			expect(code).toBe(1);
			expect(text).toContain(gap);
		},
	);

	it("looks at the review again just before merging", async () => {
		const reviewGap = vi
			.fn((): string | null => "review failed")
			.mockReturnValueOnce(null);
		const { code } = await refusal({ reviewGap });
		expect(code).toBe(1);
	});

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
			"another repository's PR",
			{
				base: { ref: "develop", repo: { full_name: "x/y" } },
				head: { sha: SHA, ref: "feat/x", repo: { full_name: "x/y" } },
			},
			"another repository",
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

	it("refuses a waiting PR with every check green", async () => {
		const output =
			"factory-controls: AGENTS.md (modified)\n❌ This PR is on Alex's must-approve list.";
		const { code, text } = await refusal({
			checkRuns: () => green(),
			humanListGuard: () => ({ ok: false, output }),
		});
		expect(code).toBe(1);
		expect(text).toContain("this PR is Alex's to merge");
		expect(text).toContain("factory-controls: AGENTS.md");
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

	it.each(["failure", "cancelled", "skipped", "neutral"])(
		"is not talked out of a %s run by a newer one with the same name",
		async (conclusion) => {
			const name = REST[0] as string;
			const runs = [check(name, conclusion), ...green()];
			const { code, text } = await refusal({ checkRuns: () => runs });
			expect(code).toBe(1);
			expect(text).toContain(`${name} (${conclusion})`);
		},
	);

	it("allows a skipped run of a job it does not expect", async () => {
		const runs = [check("Update ticket-status ledger", "skipped"), ...green()];
		expect((await run(deps({ checkRuns: () => runs }))).code).toBe(0);
	});

	it("refuses a failed run of a job it does not expect", async () => {
		const runs = [check("Update ticket-status ledger", "failure"), ...green()];
		const { code } = await refusal({ checkRuns: () => runs });
		expect(code).toBe(1);
	});

	it("ignores a cancelled Human-list run, which it redoes itself", async () => {
		const runs = [check("Human-list guard", "cancelled"), ...green()];
		expect((await run(deps({ checkRuns: () => runs }))).code).toBe(0);
	});

	it("does not count a cancelled Human-list run as the check", async () => {
		const runs = green().map((r) =>
			r.name === "Human-list guard" ? { ...r, conclusion: "cancelled" } : r,
		);
		const { code, text } = await refusal({ checkRuns: () => runs });
		expect(code).toBe(3);
		expect(text).toContain("Check missing: Human-list guard");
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

	it("reads the PR again as the last thing before merging", async () => {
		const done = green();
		let checked = 0;
		const d = deps({
			checkRuns: () => {
				checked++;
				return done;
			},
			// Retargeted once the final checks have been read.
			pullRequest: () =>
				checked < 2
					? pull()
					: pull({ base: { ref: "main", repo: { full_name: REPO } } }),
		});
		expect((await run(d)).code).toBe(1);
		expect(d.merge).not.toHaveBeenCalled();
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

	const fakeTsx = (from: string) => `#!/bin/bash\necho "${from} $*"\nexit 3\n`;

	function fixture({
		guard = "✅ Human-list guard passed.",
		guardExit = 0,
		reviews = (sha: string) => [
			verdict(sha),
			{ author: "alex", body: `Ready to merge: ${sha}` },
		],
		/** The `gh api` answer for the repo's issues; null when it fails. */
		issues = [] as object[] | null,
	} = {}) {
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
		const limits = {
			lanes: 1,
			usdCap: 15,
			ticketCap: 4,
			shiftsPerDay: 2,
			minHoursBetweenShifts: 5,
		};
		write(
			join(origin, "Docs/tickets/budget.json"),
			JSON.stringify({
				trialsPassed: true,
				holidayUntil: "2027-01-04T00:00:00Z",
				ticketSource: "issues",
				ticketAuthor: "Alex",
				modes: { trial: limits, holiday: limits, normal: limits },
			}),
		);
		write(
			join(origin, "scripts/ci-run.sh"),
			`echo "${guard}"\nexit ${guardExit}\n`,
			0o755,
		);
		const tsx = "packages/ci/node_modules/.bin/tsx";
		write(join(origin, tsx), fakeTsx("stale"), 0o755);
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
			join(dir, "comments.json"),
			reviews(sha)
				.map((c) => JSON.stringify(c))
				.join("\n"),
		);
		if (issues) write(join(dir, "issues.json"), JSON.stringify(issues));
		write(
			join(bin, "gh"),
			`#!/bin/bash
echo "$*" >> "${calls}"
case "$*" in
  *"--method PUT"*) echo '{"merged":true,"sha":"c0ffee"}' ;;
  *check-runs*) cat "${dir}/runs.json" ;;
  "api --paginate user "*|"api user "*) echo '"alex"' ;;
  *issues/7/comments*) cat "${dir}/comments.json" ;;
  *"issues?state=all"*) exec jq -c "\${@: -1}" "${dir}/issues.json" ;;
  *) cat "${dir}/pr.json" ;;
esac
`,
			0o755,
		);
		write(join(bin, "pnpm"), "#!/bin/bash\nexit 0\n", 0o755);
		vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
		// Leaves the clone's HEAD and its origin/develop both behind the origin.
		const moveDevelop = () => {
			const clone = join(work, "develop");
			git(clone, "checkout", "-qb", "local");
			write(join(clone, tsx), fakeTsx("local-head"), 0o755);
			git(clone, "commit", "-qam", "local");
			write(join(origin, tsx), fakeTsx("origin-develop"), 0o755);
			git(origin, "commit", "-qam", "newer");
		};
		return {
			dir,
			bin,
			work,
			sha,
			moveDevelop,
			calls: () => readFileSync(calls, "utf-8"),
		};
	}

	it("merges through gh with the head pinned to the reviewed commit", async () => {
		const { work, sha, calls } = fixture();
		const result = await runCli(["7", sha, work]);
		expect(result).toEqual({ code: 0, messages: [expect.any(String)] });
		expect(calls()).toContain("--paginate");
		expect(calls()).toContain("check-runs?per_page=100&filter=latest");
		expect(calls()).toContain(
			`api --method PUT repos/${REPO}/pulls/7/merge -f sha=${sha} -f merge_method=squash`,
		);
	});

	const raw = (number: number, login = "alex", labels: string[] = []) => ({
		number,
		title: `T-${number}: x`,
		user: { login },
		labels: labels.map((name) => ({ name })),
		milestone: null,
		state: "open",
		state_reason: null,
		body: "",
		created_at: "2026-12-24T09:30:00Z",
		html_url: "u",
	});
	const found = (...lines: string[]) => ({
		reviews: (sha: string) => [countedVerdict(sha, 1, ...lines)],
	});

	it.each([
		["a ticket", "Filed: T-900"],
		["a reason", "Not filed: comment wording"],
	])("merges a finding with %s", async (_, line) => {
		const { work, sha } = fixture({ ...found(line), issues: [raw(900)] });
		expect(await runCli(["7", sha, work])).toMatchObject({ code: 0 });
	});

	it("merges on the latest verdict of the head, the lines posted after the findings", async () => {
		const { work, sha } = fixture({
			reviews: (sha) => [
				countedVerdict(sha, 1),
				countedVerdict(sha, 1, "Filed: T-900"),
			],
			issues: [raw(900)],
		});
		expect(await runCli(["7", sha, work])).toMatchObject({ code: 0 });
	});

	it("reads the tickets once a run", async () => {
		const { work, sha, calls } = fixture({
			...found("Filed: T-900"),
			issues: [raw(900)],
		});
		expect(await runCli(["7", sha, work])).toMatchObject({ code: 0 });
		expect(calls().match(/issues\?state=all/g)).toHaveLength(1);
	});

	it("merges a plain PASS without reading any issue", async () => {
		const { work, sha, calls } = fixture({
			reviews: (sha) => [verdict(sha)],
			issues: null,
		});
		expect(await runCli(["7", sha, work])).toMatchObject({ code: 0 });
		expect(calls()).not.toContain("issues?state=all");
	});

	it.each<
		[string, (sha: string) => { author: string; body: string }[], string]
	>([
		[
			"a count that can't be read",
			(sha) => [
				{
					author: "alex",
					body: `Open findings: two\nNot filed: wording\nReviewed commit: ${sha}\nPASS`,
				},
			],
			"line it can count",
		],
		[
			"a ready marker with no verdict",
			(sha) => [{ author: "alex", body: `Ready to merge: ${sha}` }],
			"no verdict comment",
		],
	])("refuses %s", async (_, reviews, message) => {
		const { work, sha, calls } = fixture({ reviews });
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(result.messages.join()).toContain(message);
		expect(calls()).not.toContain("PUT");
	});

	it.each<[string, string[], object[] | null, string]>([
		["an unfiled finding", [], [], "1 open finding and 0 tickets or reasons"],
		["an unknown ticket", ["Filed: T-999"], [raw(900)], "no ticket T-999"],
		[
			"a ticket by someone else",
			["Filed: T-900"],
			[raw(900, "stranger")],
			"no ticket T-900",
		],
		[
			"a gate",
			["Filed: T-900"],
			[raw(900, "alex", ["gate:strategy"])],
			"no ticket T-900",
		],
		[
			"tickets that can't be read",
			["Filed: T-900"],
			null,
			"T-900 couldn't be confirmed",
		],
	])("refuses %s", async (_, lines, issues, message) => {
		const { work, sha, calls } = fixture({ ...found(...lines), issues });
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(result.messages.join()).toContain(message);
		expect(calls()).not.toContain("PUT");
	});

	it("does not take a guard that exits 0 without saying it passed", async () => {
		const { work, sha, calls } = fixture({ guard: "No projects matched" });
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(calls()).not.toContain("PUT");
	});

	it("does not take a guard that fails after printing the pass line", async () => {
		const { work, sha, calls } = fixture({ guardExit: 1 });
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(calls()).not.toContain("PUT");
	});

	it("refuses a waiting PR whose checks are all green", async () => {
		const { work, sha, calls } = fixture({
			guard: "❌ This PR is on Alex's must-approve list.",
			guardExit: 1,
		});
		const result = await runCli(["7", sha, work]);
		expect(result.code).toBe(1);
		expect(result.messages.join()).toContain("must-approve");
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

	// Piped in, as the reviewer runs it.
	const shell = (cwd: string, env: Record<string, string> = {}) =>
		spawnSync("bash", ["-s", "--", "7", SHA], {
			cwd,
			input: readFileSync(join(root, "scripts/merge-pr.sh"), "utf-8"),
			encoding: "utf-8",
			env: { ...process.env, ...env },
		});

	it("merge-pr.sh runs origin's develop, keeps its exit code and cleans up", () => {
		const { dir, work, moveDevelop } = fixture();
		moveDevelop();
		const scratch = join(dir, "scratch");
		mkdirSync(scratch);
		const clone = join(work, "develop");
		const result = shell(clone, { TMPDIR: scratch });
		expect(result.status).toBe(3);
		// The path shows the temp dir was made where the last line looks.
		expect(result.stdout).toMatch(
			new RegExp(
				`^origin-develop ${scratch}/questlog-merge\\.\\w+/develop/packages/ci/src/merge-pr.ts 7 ${SHA} `,
			),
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

	it.each([
		["fails", () => "exit 1"],
		["prints nothing", () => "exit 0"],
		["names a directory it did not make", (clone: string) => `echo ${clone}`],
	])("merge-pr.sh deletes nothing when mktemp %s", (_label, body) => {
		const { bin, work } = fixture();
		const clone = join(work, "develop");
		write(join(bin, "mktemp"), `#!/bin/bash\n${body(clone)}\n`, 0o755);
		const result = shell(clone);
		expect(result.status).toBe(2);
		expect(readdirSync(clone)).toEqual(
			expect.arrayContaining([".git", "Docs", "packages", "scripts"]),
		);
	});
});
