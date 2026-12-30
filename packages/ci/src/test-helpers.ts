import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type CheckRun, EXPECTED_CHECKS, REPO } from "./merge-pr.js";
import type { PullDetails } from "./pulls.js";

/** A throwaway repo. `commit` writes the files (null deletes one) and returns the commit's sha. */
export function gitFixture() {
	const dir = mkdtempSync(join(tmpdir(), "guard-fixture-"));
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
			{ cwd: dir, encoding: "utf-8", stdio: "pipe" },
		);
	git("init", "-q");
	return {
		dir,
		git,
		commit(files: Record<string, string | null>): string {
			for (const [path, content] of Object.entries(files)) {
				if (content === null) {
					rmSync(join(dir, path));
					continue;
				}
				mkdirSync(dirname(join(dir, path)), { recursive: true });
				writeFileSync(join(dir, path), content);
			}
			git("add", "-A");
			git("commit", "-qm", "c", "--allow-empty");
			return git("rev-parse", "HEAD").trim();
		},
		remove: () => rmSync(dir, { recursive: true, force: true }),
	};
}

/** An open PR into develop by Alex, with whatever a test changes. */
export function pull(
	fields: Partial<PullDetails> & { number: number },
): PullDetails {
	return {
		title: `T-000: pr ${fields.number}`,
		head: "feat/m/x",
		base: "develop",
		state: "open",
		mergedAt: null,
		sameRepo: true,
		draft: false,
		author: "alex",
		createdAt: "2026-12-24T09:05:00Z",
		sha: `sha${fields.number}`,
		url: `https://github.com/o/r/pull/${fields.number}`,
		labels: [],
		headRepo: REPO,
		...fields,
	};
}

/** Every job CI runs on a PR, green but for those named. */
export function checkRuns(changes: Record<string, string> = {}): CheckRun[] {
	return EXPECTED_CHECKS.map((name) => ({
		name,
		status: "completed",
		conclusion: changes[name] ?? "success",
		app: { slug: "github-actions" },
	}));
}

/** The reviewer's comment on a commit (.claude/agents/reviewer.md). */
export const verdict = (sha: string, word = "PASS") => ({
	author: "alex",
	body: `Findings.\n\nReviewed commit: ${sha}\n${word}\n`,
});

/** A verdict counting `open` findings, with the lines that account for them. */
export const countedVerdict = (
	sha: string,
	open: number,
	...lines: string[]
) => ({
	author: "alex",
	body: [
		"Findings.\n",
		`Open findings: ${open}`,
		...lines,
		`Reviewed commit: ${sha}`,
		"PASS-WITH-NOTES",
	].join("\n"),
});
