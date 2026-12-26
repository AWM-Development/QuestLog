import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../../..");
const hook = resolve(root, ".claude/hooks/deny-approval-label.sh");

function exitCode(tool_name: string, tool_input: unknown): number | null {
	return spawnSync(hook, {
		input: JSON.stringify({ tool_name, tool_input }),
		encoding: "utf-8",
	}).status;
}

const bash = (command: string) => exitCode("Bash", { command });

describe("deny-approval-label hook", () => {
	it.each([
		"gh pr edit 12 --add-label alex-approved",
		"gh  pr   edit 12   --add-label='alex-approved'",
		'gh pr edit 12 --add-label "alex-"approved',
		"gh pr edit 12 \\\n  --add-label \\\n  alex-approved",
		"gh -R o/r issue edit 12 --add-label bug,alex-approved",
		"gh pr create --base develop -l alex-approved",
		"gh pr create --label alex-approved --fill",
		"L=alex-approved; gh pr edit 12 --add-label $L",
		"cd /x && gh label create alex-approved",
		"gh label edit bug --name alex-approved",
		"gh label clone o/r",
		"gh api repos/o/r/issues/12/labels -f 'labels[]=alex-approved'",
		"gh api -X POST repos/o/r/labels -f name=alex-approved",
		"gh api repos/o/r/issues/12/labels --input body.json",
		`gh api graphql -f query='mutation { addLabelsToLabelable(input: {labelableId: "a", labelIds: ["b"]}) { clientMutationId } }'`,
		`gh api graphql -f query='mutation { createLabel(input: {name: "x"}) { clientMutationId } }'`,
		`gh api graphql -f query='mutation { updatePullRequest(input: {labelIds: ["b"]}) { clientMutationId } }'`,
		`curl -X POST https://api.github.com/repos/o/r/issues/12/labels -d '{"labels":["alex-approved"]}'`,
		`bash -c "gh pr edit 12 --add-label alex-approved"`,
		'gh api repos/o/r/issues/12/labels --input - <<EOF\n{"labels":["alex-approved"]}\nEOF',
		'git commit -m "$(gh pr edit 12 --add-label alex-approved)"',
		"cat <<'EOF' | bash\ngh pr edit 12 --add-label alex-approved\nEOF",
		'gh pr create -t "T-209: x" -l "alex-approved"',
		"git commit -F - <<EOF\n$(gh pr edit 12 --add-label alex-approved)\nEOF",
	])("denies shell: %s", (command) => {
		expect(bash(command)).toBe(2);
	});

	it.each([
		"ls",
		"gh pr edit 12 --add-label bug",
		"gh pr edit 12 --remove-label alex-approved",
		"gh pr view 12 --json labels -q '.labels[].name' | grep alex-approved",
		"gh pr list --label alex-approved",
		"gh label list --search alex-approved",
		"gh api repos/o/r/labels/alex-approved",
		"grep -rn alex-approved .github",
		'git commit -m "deny gh pr edit --add-label alex-approved"',
		"git commit -m \"$(cat <<'EOF'\nBlock gh label create alex-approved\nEOF\n)\"",
		"gh pr create --title t --body \"$(cat <<'EOF'\nAlex adds alex-approved; gh pr edit --add-label is denied.\nEOF\n)\"",
		"cat > notes.md <<'EOF'\ngh pr edit --add-label alex-approved\nEOF",
		"gh pr comment 12 --body 'waiting for the alex-approved label'",
		'gh pr create -t "T-209: alex-approved" -l bug',
		"git commit -F - <<'EOF'\nDeny gh pr edit --add-label alex-approved\nEOF",
	])("allows shell: %s", (command) => {
		expect(bash(command)).toBe(0);
	});

	it.each([
		["mcp__github__add_labels_to_issue", { labels: ["alex-approved"] }],
		[
			"mcp__github__issue_write",
			{ method: "update", labels: ["alex-approved"] },
		],
		["mcp__plugin_x_github__create_label", { name: "alex-approved" }],
		[
			"mcp__api__call",
			{ path: "/repos/o/r/issues/1/labels", body: "alex-approved" },
		],
		["mcp__api__graphql", { query: "mutation { addLabelsToLabelable }" }],
		[
			"mcp__terminal__run_in_terminal",
			{ command: "gh label create alex-approved" },
		],
		["Monitor", { command: "gh pr edit 1 --add-label alex-approved" }],
	])("denies tool %s", (name, input) => {
		expect(exitCode(name, input)).toBe(2);
	});

	it.each([
		[
			"Edit",
			{ file_path: "a.md", new_string: "gh pr edit --add-label alex-approved" },
		],
		["Write", { file_path: "a.yml", content: "labels: [alex-approved]" }],
		["mcp__github__list_issues", { labels: ["alex-approved"] }],
		["mcp__github__create_or_update_file", { content: "alex-approved label" }],
		["mcp__github__add_issue_comment", { body: "needs alex-approved" }],
		["mcp__github__issue_write", { labels: ["bug"] }],
	])("allows tool %s", (name, input) => {
		expect(exitCode(name, input)).toBe(0);
	});

	it("runs the workflow on every event that can change the answer", () => {
		const workflow = readFileSync(
			resolve(root, ".github/workflows/human-list.yml"),
			"utf-8",
		);
		expect(workflow).toContain(
			"types: [opened, synchronize, reopened, labeled, unlabeled, edited]",
		);
		expect(workflow).toContain("actions: read");
		expect(workflow).toContain("issues: read");
		// One write permission only: the status that says a PR waits (T-693).
		expect(workflow.match(/\bwrite(-all)?\b/g)).toEqual(["write"]);
		expect(workflow).toContain("statuses: write");
	});

	it("is registered as a PreToolUse hook for shell and MCP tools", () => {
		const settings = JSON.parse(
			readFileSync(resolve(root, ".claude/settings.json"), "utf-8"),
		);
		const [entry] = settings.hooks.PreToolUse;
		expect(entry.hooks[0].command).toContain("deny-approval-label.sh");
		for (const tool of ["Bash", "Monitor", "mcp__github__create_label"]) {
			expect(new RegExp(`^(?:${entry.matcher})$`).test(tool)).toBe(true);
		}
	});
});
