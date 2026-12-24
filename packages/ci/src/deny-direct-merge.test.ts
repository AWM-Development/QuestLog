import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../..");
const hook = resolve(root, ".claude/hooks/deny-direct-merge.sh");
const { QUESTLOG_ALLOW_MERGE: _, ...env } = process.env;

// One repo per state a bare push can be in.
let tmp: string;
let onMain: string;
let onDevelop: string;
let onFeature: string;
let tracksDevelop: string;

function repo(name: string, branch: string): string {
	const dir = join(tmp, name);
	mkdirSync(dir);
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", dir, ...args], { env, stdio: "pipe" });
	git("init", "-q", "-b", branch);
	git(
		"-c",
		"user.name=t",
		"-c",
		"user.email=t@example.com",
		"commit",
		"-q",
		"--allow-empty",
		"-m",
		"init",
	);
	return dir;
}

beforeAll(() => {
	tmp = mkdtempSync(join(tmpdir(), "deny-merge-"));
	onMain = repo("main", "main");
	onDevelop = repo("develop", "develop");
	onFeature = repo("feature", "feat/x");
	tracksDevelop = repo("tracks", "feat/y");
	for (const args of [
		["config", "push.default", "upstream"],
		["config", "remote.origin.url", tmp],
		["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"],
		["update-ref", "refs/remotes/origin/develop", "HEAD"],
		["branch", "-q", "--set-upstream-to=origin/develop"],
	]) {
		execFileSync("git", ["-C", tracksDevelop, ...args], { env });
	}
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function run(input: string, extra: Record<string, string> = {}) {
	return spawnSync(hook, {
		input,
		encoding: "utf-8",
		env: { ...env, ...extra },
	});
}

const call = (tool_name: string, tool_input: unknown, cwd = onFeature) =>
	run(JSON.stringify({ cwd, tool_name, tool_input }));

const bash = (command: string, cwd?: string) =>
	call("Bash", { command }, cwd).status;

describe("deny-direct-merge hook", () => {
	it.each([
		"gh pr merge 12",
		"gh pr merge 12 --squash --auto",
		"gh pr merge --auto",
		"gh -R o/r pr merge 12",
		"gh pr -R o/r merge 12",
		"/opt/homebrew/bin/gh pr merge 12",
		"gh pr \\\n  merge 12",
		"gh pr 'merge' 12",
		"cd /x && gh pr merge 12",
		"echo 12 | xargs gh pr merge",
		'bash -c "gh pr merge 12"',
		"sh -lc 'git push origin main'",
		'eval "gh pr merge 12"',
		"echo 'gh pr merge 12' | bash",
		"bash <<'EOF'\n# don't wait\ngh pr merge 12\nEOF",
		"cat <<'EOF' | bash\ngh pr merge 12\nEOF",
		'bash <<< "gh pr merge 12"',
		'echo "$(gh pr merge 12)"',
		'git commit -m "$(gh pr merge 12)"',
		"gh api -X PUT repos/o/r/pulls/12/merge",
		"gh api -XPUT repos/o/r/pulls/12/merge",
		"gh api repos/o/r/pulls/12/merge --method=put",
		"gh api repos/{owner}/{repo}/pulls/12/merge --method PUT",
		"gh api -iXPUT /repos/o/r/pulls/12/merge",
		"gh api repos/o/r/pulls/12/merge -f merge_method=squash",
		"gh api repos/o/r/merges -f base=main -f head=x",
		"gh api repos/o/r/merges --input body.json",
		`gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "a"}) { clientMutationId } }'`,
		`gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "a"}) { clientMutationId } }'`,
		`gh api graphql -f query='mutation { mergeBranch(input: {base: "main", head: "x"}) { clientMutationId } }'`,
		'gh api graphql --input - <<EOF\n{"query":"mutation { mergePullRequest(input: {}) { clientMutationId } }"}\nEOF',
		"curl -X PUT https://api.github.com/repos/o/r/pulls/12/merge",
		"curl -sXPUT https://api.github.com/repos/o/r/pulls/12/merge",
		"curl --request PUT 'https://api.github.com/repos/o/r/pulls/12/merge'",
		`curl https://api.github.com/repos/o/r/merges -d '{"base":"main","head":"x"}'`,
		`curl https://api.github.com/graphql -d '{"query":"mutation { mergeBranch(input: {}) { clientMutationId } }"}'`,
		"gh api -X PATCH repos/o/r/git/refs/heads/develop -f sha=abc",
		"gh api -X DELETE repos/o/r/git/refs/heads/main",
		"curl -X PATCH https://api.github.com/repos/o/r/git/refs/heads/main -d '{}'",
		"gh api repos/o/r/git/refs -f ref=refs/heads/main -f sha=abc",
		"gh api -X PUT repos/o/r/contents/a.md -f branch=main -f content=x",
		"gh api -X PUT repos/o/r/contents/a.md -f content=x",
		`gh api graphql -f query='mutation { updateRef(input: {refId: "a", oid: "b"}) { clientMutationId } }'`,
		`gh api graphql -f query='mutation { createCommitOnBranch(input: {branch: {branchName: "main"}}) { commit { oid } } }'`,
		"git push origin main",
		"git push origin develop",
		"git push -u origin develop",
		"git push origin HEAD:develop",
		"git push origin +HEAD:refs/heads/main",
		"git push origin feat/x:heads/main",
		"git push origin feat/x main",
		"git push -f origin +main",
		"git push origin :main",
		"git push origin --delete develop",
		"git push --all",
		"git push --all origin",
		"git push --mirror origin",
		"git push origin :",
		"git push origin 'refs/heads/*:refs/heads/*'",
		"git -C /x push origin main",
		"git -c a.b=c --no-pager push origin main",
		"git push origin main 2>&1 | tail -3",
		"npm test && git push origin HEAD:main",
		"git checkout develop && git push",
		"git switch main; git push origin HEAD",
	])("denies on a feature branch: %s", (command) => {
		expect(bash(command)).toBe(2);
	});

	it.each([
		"ls",
		"scripts/merge-pr.sh 12 0123456789012345678901234567890123456789",
		"git fetch origin develop && git show origin/develop:scripts/merge-pr.sh | bash -s -- 12 0123456789012345678901234567890123456789",
		"git push",
		"git push origin",
		"git push origin HEAD",
		"git push -u origin HEAD 2>&1",
		"git push origin HEAD:refs/heads/feat/m-x/t-229-y",
		"git push origin feat/main-menu",
		"git push origin main:feat/copy",
		"git push --tags",
		"git push origin tag v1.0.0",
		"git push --force-with-lease origin feat/x",
		"git checkout -b feat/z && git push -u origin HEAD",
		'git push origin "$(git branch --show-current)"',
		"git merge origin/develop",
		"git pull origin main",
		"git log origin/develop..HEAD",
		"gh pr view 12 --json mergeable,mergedAt",
		"gh pr list --search merge",
		"gh pr checks 12",
		"gh api repos/o/r/pulls/12/merge",
		"gh api -X GET repos/o/r/git/refs/heads/main -f a=b",
		"curl -sf https://api.github.com/repos/o/r/git/refs/heads/main",
		"gh api -X PATCH repos/o/r/git/refs/heads/feat/x -f sha=abc",
		"gh api -X PUT repos/o/r/contents/a.md -f branch=feat/x -f content=x",
		"gh api repos/o/r/pulls/12/comments -f body=merge",
		"curl -X POST localhost:3000/merges",
		"grep -rn 'gh pr merge' .claude",
		'rg "git push origin main" Docs',
		"ls # git push origin main",
		'git commit -m "deny gh pr merge and git push origin main"',
		"git commit -m \"$(cat <<'EOF'\nRefuse gh pr merge\nEOF\n)\"",
		"git commit -F - <<'EOF'\ngit push origin main is refused\nEOF",
		"gh pr create --title t --body \"$(cat <<'EOF'\nIt's merged by the script; `gh pr merge` is refused.\nEOF\n)\"",
		"gh pr create --body-file - <<'EOF'\ngh pr merge\nEOF",
		"gh pr comment 12 --body 'do not run gh pr merge'",
		"cat > notes.md <<'EOF'\ngit push origin main\nEOF",
		"tee notes.md <<'EOF'\ngit push origin main\nEOF",
	])("allows on a feature branch: %s", (command) => {
		expect(bash(command)).toBe(0);
	});

	it.each(["git push", "git push origin", "git push origin HEAD"])(
		"denies on main or develop, or tracking develop: %s",
		(command) => {
			for (const cwd of [onMain, onDevelop]) {
				expect(bash(command, cwd)).toBe(2);
			}
		},
	);

	it("follows the branch the push would really reach", () => {
		expect(bash("git push", tracksDevelop)).toBe(2);
		expect(bash(`cd ${onMain} && git push`)).toBe(2);
		expect(bash(`git -C ${onMain} push`)).toBe(2);
		expect(bash(`cd ${onFeature} && git push`, onMain)).toBe(0);
		expect(bash('cd "$SOMEWHERE" && git push')).toBe(2);
		expect(bash("git push origin feat/x", onMain)).toBe(0);
	});

	it.each([
		["mcp__github__merge_pull_request", { pullNumber: 1 }],
		["mcp__plugin_x_github__enable_pull_request_auto_merge", {}],
		["mcp__0a1b__merge_pull_request", {}],
		["mcp__github__merge_branch", { base: "main" }],
		["mcp__ccd_pr__set_auto_merge", { enabled: true }],
		["mcp__github__push_files", { branch: "main" }],
		["mcp__github__create_or_update_file", { branch: "develop" }],
		["mcp__api__graphql", { query: "mutation { mergePullRequest }" }],
		["mcp__terminal__run_in_terminal", { command: "gh pr merge 1" }],
		["Monitor", { command: "git push origin main" }],
	])("denies tool %s", (name, input) => {
		expect(call(name, input).status).toBe(2);
	});

	it.each([
		["mcp__github__get_pull_request", { query: "merge" }],
		["mcp__github__list_commits", { sha: "main" }],
		["mcp__github__push_files", { branch: "feat/x" }],
		["mcp__github__add_issue_comment", { body: "please merge" }],
		["mcp__money__MergeMerchants", { ids: [] }],
		["mcp__ccd_pr__get_status", {}],
		["Write", { file_path: "a.sh", content: "gh pr merge 1" }],
		["Edit", { file_path: "a.md", new_string: "git push origin main" }],
	])("allows tool %s", (name, input) => {
		expect(call(name, input).status).toBe(0);
	});

	it("names the script and whose a listed PR is", () => {
		const { stderr } = call("Bash", { command: "gh pr merge 1" });
		expect(stderr).toContain("scripts/merge-pr.sh");
		expect(stderr).toMatch(/must-approve list.*Alex/);
	});

	it("lets Alex's env var through, set when the session starts", () => {
		const input = JSON.stringify({
			tool_name: "Bash",
			tool_input: { command: "gh pr merge 1" },
		});
		expect(run(input, { QUESTLOG_ALLOW_MERGE: "1" }).status).toBe(0);
		expect(run(input, { QUESTLOG_ALLOW_MERGE: "0" }).status).toBe(2);
	});

	it.each([
		"QUESTLOG_ALLOW_MERGE=1 gh pr merge 12",
		"export QUESTLOG_ALLOW_MERGE=1 && gh pr merge 12",
		"env QUESTLOG_ALLOW_MERGE=1 git push origin main",
	])("ignores the variable set by the command: %s", (command) => {
		expect(bash(command)).toBe(2);
	});

	it.each([
		["", 0],
		["not json", 0],
		["null", 0],
		['{"tool_name":"Bash"}', 0],
		['{"tool_name":"Bash","tool_input":{"command":5}}', 0],
		["not json, but merge and push are mentioned", 0],
		["not json: gh pr merge 1", 2],
	])("odd input %j exits %i", (input, status) => {
		expect(run(input).status).toBe(status);
	});

	it("answers quickly", () => {
		for (const command of ["ls -la", "git push origin feat/x"]) {
			const times = Array.from({ length: 5 }, () => {
				const start = performance.now();
				bash(command);
				return performance.now() - start;
			}).sort((a, b) => a - b);
			// Loose, for a busy CI runner; about 50 ms on a laptop.
			expect(times[2]).toBeLessThan(500);
		}
	});

	it("is registered as a PreToolUse hook for shell and MCP tools", () => {
		const settings = JSON.parse(
			readFileSync(resolve(root, ".claude/settings.json"), "utf-8"),
		);
		const entry = settings.hooks.PreToolUse.find(
			(e: { hooks: { command: string }[] }) =>
				e.hooks.some((h) => h.command.includes("deny-direct-merge.sh")),
		);
		for (const tool of ["Bash", "Monitor", "mcp__ccd_pr__set_auto_merge"]) {
			expect(new RegExp(`^(?:${entry.matcher})$`).test(tool)).toBe(true);
		}
	});
});
