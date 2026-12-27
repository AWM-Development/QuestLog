import { execFileSync } from "node:child_process";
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
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS_MS, REPO, prChecker, runPrGuard } from "./pr-guard.js";
import { pull } from "./test-helpers.js";

const dirs: string[] = [];
afterEach(() => {
	vi.unstubAllEnvs();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function write(path: string, content: string) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
	chmodSync(path, 0o755);
}

/** Stands in for develop's guard, answering by the PR's labels. */
const CI_RUN = `echo "$1 $PR_NUMBER $HEAD_SHA $HEAD_REF $HEAD_REPO $GITHUB_REPOSITORY $BASE_BRANCH" >> "$CALLS"
git -C "$GUARD_REPO_ROOT" rev-parse HEAD >> "$CALLS"
ls "$GUARD_REPO_ROOT" >> "$CALLS"
case "$PR_LABELS" in
  *held*) echo "outcome=waiting" >> "$GITHUB_OUTPUT"; exit 1 ;;
  *broken*)
    echo "> @questlog/ci human-list-guard"
    printf '/x/guard.ts:1\\n  throw\\n\\nError: gh: Bad credentials (HTTP 401)\\n' >&2
    exit 1 ;;
  *silent*) echo "No projects matched" ;;
  *late*) echo "outcome=passed" >> "$GITHUB_OUTPUT"; exit 1 ;;
  *hang*) echo "outcome=passed" >> "$GITHUB_OUTPUT"; exec sleep 20 ;;
  *) echo "outcome=passed" >> "$GITHUB_OUTPUT" ;;
esac
`;

/** A checkout whose origin has develop and two PR heads, and a fake pnpm. */
function fixture() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "pr-guard-")));
	dirs.push(dir);
	const git = (cwd: string, ...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@t", ...args],
			{ cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] },
		).trim();
	const origin = join(dir, "origin");
	mkdirSync(origin);
	git(origin, "init", "-q", "-b", "develop");
	write(join(origin, "scripts/ci-run.sh"), CI_RUN);
	git(origin, "add", "-A");
	git(origin, "commit", "-qm", "base");
	const head = (n: number) => {
		git(origin, "checkout", "-qb", `feat/${n}`, "develop");
		git(origin, "commit", "-qm", `pr ${n}`, "--allow-empty");
		git(origin, "update-ref", `refs/pull/${n}/head`, "HEAD");
		return git(origin, "rev-parse", "HEAD");
	};
	const shas = [head(7), head(8)];
	git(origin, "checkout", "-q", "develop");
	const root = join(dir, "root");
	git(dir, "clone", "-q", origin, root);

	const calls = join(dir, "calls");
	writeFileSync(calls, "");
	write(
		join(dir, "bin/pnpm"),
		`#!/bin/sh\necho "pnpm $*" >> "${calls}"\n[ -z "$PNPM_HANG" ] || exec sleep 20\nexit "\${PNPM_EXIT:-0}"\n`,
	);
	const realGit = execFileSync("sh", ["-c", "command -v git"], {
		encoding: "utf-8",
	}).trim();
	write(
		join(dir, "bin/git"),
		`#!/bin/sh\nif [ "$1" = fetch ] && [ -n "$GIT_HANG" ]; then exec sleep 20; fi\nexec ${realGit} "$@"\n`,
	);
	const temp = join(dir, "temp");
	mkdirSync(temp);
	vi.stubEnv("PATH", `${join(dir, "bin")}:${process.env.PATH}`);
	vi.stubEnv("TMPDIR", temp);
	vi.stubEnv("CALLS", calls);

	const pr = (number: number, ...labels: string[]) =>
		pull({
			number,
			head: `feat/${number}`,
			sha: shas[number - 7],
			labels,
		});
	return {
		root,
		temp,
		shas,
		pr,
		git,
		calls: () => readFileSync(calls, "utf-8"),
		worktrees: () => git(root, "worktree", "list").split("\n").length,
	};
}

describe("prChecker", () => {
	it("gives each PR the guard's answer for its own labels and head", () => {
		const { root, temp, shas, pr, calls, worktrees } = fixture();
		const guard = prChecker(root);

		expect(guard.check(pr(7, "held"))).toEqual({ outcome: "waiting" });
		expect(guard.check(pr(8, "other"))).toEqual({ outcome: "passed" });

		for (const [number, sha] of [
			[7, shas[0]],
			[8, shas[1]],
		]) {
			expect(calls()).toContain(
				`human-list ${number} ${sha} feat/${number} ${REPO} ${REPO} develop\n${sha}\n`,
			);
		}
		// One install for both.
		expect(
			calls().match(/^pnpm install .*--filter @questlog\/ci\.\.\.$/gm),
		).toHaveLength(1);
		// `ls` of a target printed nothing: the PR's files are never written out.
		expect(calls()).not.toMatch(/^scripts$/m);

		guard.close();
		expect(readdirSync(temp)).toEqual([]);
		expect(worktrees()).toBe(1);
	});

	it.each([
		["broken", "Error: gh: Bad credentials (HTTP 401)"],
		["silent", "No projects matched"],
		["late", "exit status 1"],
	])("has no answer when the guard is %s, and says why", (label, why) => {
		const { root, temp, pr, worktrees } = fixture();
		const guard = prChecker(root);

		expect(guard.check(pr(7, label))).toEqual({ outcome: null, why });
		expect(guard.check(pr(8))).toEqual({ outcome: "passed" });

		guard.close();
		expect(readdirSync(temp)).toEqual([]);
		expect(worktrees()).toBe(1);
	});

	it.each([
		["guard", "hang", undefined, "no answer in 1.5 seconds"],
		["git", "other", "GIT_HANG", "no answer in 1.5 seconds"],
		["install", "other", "PNPM_HANG", "no answer in 1.5 seconds"],
	] as const)("stops a %s call that hangs", (call, label, hang, why) => {
		const { root, pr } = fixture();
		if (hang) vi.stubEnv(hang, "1");
		const guard = prChecker(root, { ...LIMITS_MS, [call]: 1500 });

		const verdict = guard.check(pr(7, label));
		expect(verdict).toMatchObject({ outcome: null });
		expect(verdict).toHaveProperty("why", expect.stringContaining(why));
		guard.close();
	});

	it("says in the output why a guard with no exit status has no answer", () => {
		const { root, temp, shas } = fixture();

		const run = runPrGuard(
			root,
			join(temp, "target"),
			{
				number: 7,
				sha: shas[0] as string,
				ref: "feat/7",
				repo: REPO,
				labels: ["hang"],
			},
			{ ...LIMITS_MS, guard: 1500 },
		);

		expect(run).toMatchObject({ status: null, outcome: null });
		expect(run.output).toContain(
			"The guard did not finish: no answer in 1.5 seconds",
		);
	});

	it("says why for a head it can't check out, and goes on", () => {
		const { root, temp, pr } = fixture();
		const guard = prChecker(root);

		const gone = guard.check({ ...pr(7), number: 99 });
		expect(gone).toMatchObject({ outcome: null });
		expect(gone).toHaveProperty("why", expect.stringContaining("99"));
		expect(guard.check(pr(8))).toEqual({ outcome: "passed" });

		guard.close();
		expect(readdirSync(temp)).toEqual([]);
	});

	it.each([
		[
			"the fetch",
			"origin",
			(root: string) => rmSync(join(root, "../origin"), { recursive: true }),
		],
		["the install", "exit status 1", () => vi.stubEnv("PNPM_EXIT", "1")],
	])(
		"tries once when %s fails, and leaves nothing behind",
		(_n, why, break_) => {
			const { root, temp, pr, calls, worktrees } = fixture();
			break_(root);
			const guard = prChecker(root);

			const first = guard.check(pr(7));
			expect(first).toHaveProperty("why", expect.stringContaining(why));
			expect(guard.check(pr(8))).toEqual(first);
			expect(calls().match(/^pnpm /gm)?.length ?? 0).toBeLessThan(2);

			guard.close();
			expect(readdirSync(temp)).toEqual([]);
			expect(worktrees()).toBe(1);
		},
	);

	it("does nothing until asked", () => {
		const { root, temp, calls } = fixture();
		prChecker(root).close();
		expect(readdirSync(temp)).toEqual([]);
		expect(calls()).toBe("");
	});
});
