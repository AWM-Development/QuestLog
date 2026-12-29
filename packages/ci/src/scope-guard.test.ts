import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	type ScopeGuardDeps,
	parseContextFiles,
	runScopeGuard,
} from "./scope-guard.js";
import { gitFixture } from "./test-helpers.js";

function deps(overrides: Partial<ScopeGuardDeps>): ScopeGuardDeps {
	return {
		headBranch: "feat/m-pipeline/t-200-example",
		baseBranchName: "develop",
		changedFiles: () => [],
		readFile: () => null,
		readBaseFile: () => null,
		baseTickets: () => new Map(),
		...overrides,
		allChanges: overrides.allChanges ?? overrides.changedFiles ?? (() => []),
	};
}

describe("parseContextFiles", () => {
	it("extracts each path from a Context files: block", () => {
		const content = [
			"Context files (load ONLY these):",
			"  - .github/workflows/ci.yml (mockup-guard job — same shape)",
			'  - Docs/tickets/TICKET_SPEC.md § "Context files" field notes',
			"",
			"Mockup: none",
		].join("\n");
		expect(parseContextFiles(content)).toEqual([
			".github/workflows/ci.yml",
			"Docs/tickets/TICKET_SPEC.md",
		]);
	});

	it("returns an empty array when there is no Context files: block", () => {
		expect(parseContextFiles("Priority: P1\n\nBranch: feat/x\n")).toEqual([]);
	});

	it("stops at the first blank line after the block", () => {
		const content = [
			"Context files (load ONLY these):",
			"  - packages/ci/src/gate-guard.ts",
			"",
			"Mockup: none",
			"  - Docs/tickets/TICKET_SPEC.md",
		].join("\n");
		expect(parseContextFiles(content)).toEqual([
			"packages/ci/src/gate-guard.ts",
		]);
	});
});

describe("runScopeGuard", () => {
	it.each([
		["Docs/changelog.d/T-200.md", 0],
		["Docs/implementation-notes.d/T-200.md", 0],
		["CHANGELOG.md", 0],
		["Docs/IMPLEMENTATION_NOTES.md", 0],
		["Docs/changelog.d/README.md", 1],
		["Docs/implementation-notes.d/README.md", 1],
	])("treats an edit to %s as %i out-of-scope warnings", (path, count) => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{ path: "Docs/tickets/done/T-200-example.md", status: "added" },
					{ path, status: "modified" },
				],
				readFile: () => "Context files (load ONLY these):\n  - foo.ts\n",
			}),
		);
		expect(result.warnings).toHaveLength(count);
	});

	it("passes trivially for a non-ticket-implementation PR (branch not feat/*)", () => {
		const result = runScopeGuard(
			deps({
				headBranch: "chore/m-audit/t-200-example",
				changedFiles: () => [
					{ path: "Docs/mockups/foo.png", status: "modified" },
				],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
		expect(result.warnings).toEqual([]);
	});

	it("hard-fails when the PR's base branch isn't develop", () => {
		const result = runScopeGuard(
			deps({
				baseBranchName: "main",
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures.some((f) => /base branch/.test(f))).toBe(true);
	});

	it("hard-fails when the diff touches Docs/mockups/", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
					{ path: "Docs/mockups/foo/bar.png", status: "modified" },
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.failures.some((f) => /Docs\/mockups\//.test(f))).toBe(true);
	});

	it("warns on a changed file outside both the declared Context files: set and the diff's own new files", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
					{ path: "packages/ci/src/gate-guard.ts", status: "modified" },
					{
						path: "apps/server/src/routers/unrelated.router.ts",
						status: "modified",
					},
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - packages/ci/src/gate-guard.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.failures).toEqual([]);
		expect(result.warnings).toHaveLength(1);
		expect(result.warnings[0]).toMatch(
			/apps\/server\/src\/routers\/unrelated\.router\.ts/,
		);
	});

	it("does not warn on a newly-added file even though it's outside Context files:", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
					{
						path: "Docs/tickets/reports/T-200-example.md",
						status: "added",
					},
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.warnings).toEqual([]);
	});

	it("does not warn on the standard wrap-up files (CHANGELOG.md, IMPLEMENTATION_NOTES.md, a milestone doc) even though they're modified, not added, and never declared", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
					{ path: "CHANGELOG.md", status: "modified" },
					{ path: "Docs/IMPLEMENTATION_NOTES.md", status: "modified" },
					{
						path: "Docs/milestones/MILESTONES_V1_1_MCP.md",
						status: "modified",
					},
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.warnings).toEqual([]);
	});

	it("does not warn on a changed file that is inside the declared Context files: set", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/done/T-200-example.md",
						status: "added",
					},
					{ path: "foo.ts", status: "modified" },
				],
				readFile: (path) =>
					path === "Docs/tickets/done/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.warnings).toEqual([]);
	});

	it("resolves the ticket via an in-progress/ file when no done/ file is present in the diff", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "Docs/tickets/in-progress/T-200-example.md",
						status: "added",
					},
					{
						path: "apps/server/src/routers/unrelated.router.ts",
						status: "modified",
					},
				],
				readFile: (path) =>
					path === "Docs/tickets/in-progress/T-200-example.md"
						? "Context files (load ONLY these):\n  - foo.ts\n"
						: null,
			}),
		);
		expect(result.warnings).toHaveLength(1);
	});

	it("passes with no warnings when no ticket file is found in the diff (still a feat/* branch)", () => {
		const result = runScopeGuard(
			deps({
				changedFiles: () => [
					{
						path: "apps/server/src/routers/unrelated.router.ts",
						status: "modified",
					},
				],
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.warnings).toEqual([]);
	});
});

describe("runScopeGuard with a plan", () => {
	const ticketPath = "Docs/tickets/backlog/T-200-example.md";
	const ticket = (files: string[], branch = "") =>
		[
			`Branch: ${branch}`,
			"",
			"## Plan",
			"",
			"**Files in scope:**",
			...files.map((f) => `  - ${f}`),
		].join("\n");
	const run = (
		paths: string[],
		files = ["src/a.ts", "src/new/** (new)"],
		overrides: Partial<ScopeGuardDeps> = {},
	) =>
		runScopeGuard(
			deps({
				changedFiles: () =>
					paths.map((path) => ({ path, status: "modified" as const })),
				baseTickets: () => new Map([[ticketPath, ticket(files)]]),
				...overrides,
			}),
		);

	it("fails on a file outside Files in scope, though the PR carries no ticket file", () => {
		const result = run(["src/a.ts", "src/b.ts"]);
		expect(result.ok).toBe(false);
		expect(result.failures).toEqual([
			`src/b.ts is outside the Files in scope of ${ticketPath} on the base branch. Stop and tell the orchestrator, or widen the plan on develop.`,
		]);
	});

	it("passes files in scope, matching globs and (new) entries", () => {
		expect(run(["src/a.ts", "src/new/deep/c.ts"]).ok).toBe(true);
	});

	it("fails on a newly added file that is out of scope", () => {
		const result = run([], undefined, {
			changedFiles: () => [{ path: "src/b.ts", status: "added" }],
		});
		expect(result.ok).toBe(false);
	});

	it("fails when an out-of-scope file is renamed into scope", () => {
		const result = run([], undefined, {
			changedFiles: () => [{ path: "src/a.ts", status: "renamed" }],
			allChanges: () => [
				{ path: "src/a.ts", status: "added" },
				{ path: "src/old.ts", status: "deleted" },
			],
		});
		expect(result.failures).toHaveLength(1);
	});

	it.each([
		"Docs/tickets/backlog/T-200-example.md",
		"Docs/tickets/done/T-200-example.md",
		"Docs/tickets/reports/T-200-example.md",
		"Docs/changelog.d/T-200.md",
		"Docs/implementation-notes.d/T-200.md",
	])("always allows %s", (path) => {
		expect(run([path]).ok).toBe(true);
	});

	it.each([
		"Docs/tickets/done/T-201-other.md",
		"Docs/tickets/reports/T-201-other.md",
		"Docs/changelog.d/T-201.md",
		"CHANGELOG.md",
		"pnpm-lock.yaml",
	])("does not allow %s", (path) => {
		expect(run([path]).ok).toBe(false);
	});

	it.each(["apps/web/package.json", "apps/*/package.json"])(
		"allows pnpm-lock.yaml when %s is in scope",
		(entry) => {
			const result = run(["apps/web/package.json", "pnpm-lock.yaml"], [entry]);
			expect(result.ok).toBe(true);
		},
	);

	const milestone = "Docs/milestones/MILESTONES_V1.md";
	it.each([
		["- [x] one\n- [ ] two\n", true],
		["- [x] one, reworded\n- [ ] two\n", false],
	])("allows a milestone doc only for a tick: %j is %s", (head, ok) => {
		const result = run([milestone], undefined, {
			readBaseFile: () => "- [ ] one\n- [ ] two\n",
			readFile: () => head,
		});
		expect(result.ok).toBe(ok);
	});

	it("reads the base branch's plan, not the PR's wider one", () => {
		const moved = "Docs/tickets/done/T-200-example.md";
		const result = run([moved, "src/b.ts"], undefined, {
			readFile: () => ticket(["src/b.ts"]),
		});
		expect(result.ok).toBe(false);
	});

	it("judges a ticket branch that is not feat/*", () => {
		const result = run(["src/b.ts"], undefined, {
			headBranch: "fix/m-bug/t-200-example",
		});
		expect(result.ok).toBe(false);
	});

	it("picks the ticket whose Branch: is the head branch when a number is reused", () => {
		const result = run(["src/b.ts"], undefined, {
			baseTickets: () =>
				new Map([
					["Docs/tickets/archive/T-200-old.md", ticket(["src/a.ts"])],
					[ticketPath, ticket(["src/b.ts"], "feat/m-pipeline/t-200-example")],
				]),
		});
		expect(result.ok).toBe(true);
	});

	it("fails a Plan that lists no paths", () => {
		const result = run([], []);
		expect(result.ok).toBe(false);
		expect(result.failures[0]).toMatch(/lists no paths/);
	});

	it("only warns for a ticket with no Plan", () => {
		const result = run(["src/b.ts"], undefined, {
			baseTickets: () => new Map([[ticketPath, "Branch: x\n"]]),
		});
		expect(result.ok).toBe(true);
	});

	it("does not take another ticket's plan", () => {
		const result = run(["src/b.ts"], undefined, {
			headBranch: "feat/m-pipeline/t-2000-example",
		});
		expect(result.ok).toBe(true);
	});

	it("allows the ticket's own cost report, and no other's", () => {
		expect(run(["Docs/tickets/cost-reports/T-200.usage.json"]).ok).toBe(true);
		expect(run(["Docs/tickets/cost-reports/T-201.usage.json"]).ok).toBe(false);
	});

	it.each([
		["Docs/tickets/gated/G-900-new.md", "added", true],
		["Docs/tickets/gated/G-049-old.md", "modified", false],
		["Docs/tickets/gated/G-049-old.md", "deleted", false],
		["Docs/tickets/gated/resolved/G-900-new.md", "added", false],
	] as const)("gate stub %s (%s) passes: %s", (path, status, ok) => {
		const result = run([], undefined, {
			changedFiles: () => [{ path, status }],
		});
		expect(result.ok).toBe(ok);
	});

	it("does not exempt moving another ticket from backlog to queue", () => {
		const result = run([], undefined, {
			allChanges: () => [
				{ path: "Docs/tickets/backlog/T-201-next.md", status: "deleted" },
				{ path: "Docs/tickets/queue/T-201-next.md", status: "added" },
			],
		});
		expect(result.failures).toHaveLength(2);
	});

	it("fails with the parser's message on a list it can't read", () => {
		const result = run(["src/a.ts"], ["a.ts, b.ts"]);
		expect(result.ok).toBe(false);
		expect(result.failures[0]).toMatch(
			/T-200-example\.md.*can't read.*a\.ts, b\.ts.*widen the plan on develop/,
		);
	});
});

describe("runScopeGuard branch names", () => {
	it.each([
		"feat/m-x/t900-y",
		"chore/t-900_y",
		"fix/m-bug/t_900-y",
		"feat/t-900.y",
	])("fails the near-miss %s with the expected form", (headBranch) => {
		const result = runScopeGuard(deps({ headBranch }));
		expect(result.ok).toBe(false);
		expect(result.failures[0]).toMatch(/t-###-<slug>/);
	});

	it.each([
		"feat/m-x/t-900-y",
		"feat/m-obs/t-057a-tier-taxonomy",
		"feat/m-x/no-ticket",
		"fix/m-security/s-900-x",
		"chore/bump-t3-stack",
		"chore/env-fixes-t152-followup",
		"tickets/t900",
		"develop",
	])("passes %s", (headBranch) => {
		expect(runScopeGuard(deps({ headBranch })).ok).toBe(true);
	});
});

describe("runScopeGuard with tickets on GitHub", () => {
	const plan = (files: string[]) =>
		[
			"## Plan",
			"",
			"**Files in scope:**",
			...files.map((f) => `  - ${f}`),
		].join("\n");
	const PLAN = "Docs/tickets/plans/T-200.md";
	const run = (paths: string[], overrides: Partial<ScopeGuardDeps> = {}) =>
		runScopeGuard(
			deps({
				ticketSource: () => "issues",
				changedFiles: () =>
					paths.map((path) => ({ path, status: "modified" as const })),
				baseTickets: () => new Map([[PLAN, plan(["src/a.ts"])]]),
				...overrides,
			}),
		);

	it("holds the PR to the committed plan", () => {
		expect(run(["src/a.ts"]).ok).toBe(true);
		expect(run(["src/b.ts"]).failures).toEqual([
			`src/b.ts is outside the Files in scope of ${PLAN} on the base branch. Stop and tell the orchestrator, or widen the plan on develop.`,
		]);
	});

	it("fails a PR that edits its own plan to add a file", () => {
		const result = run([PLAN, "src/b.ts"], {
			readFile: () => plan(["src/a.ts", "src/b.ts"]),
		});
		expect(result.ok).toBe(false);
		expect(result.failures.map((f) => f.split(" ")[0])).toEqual([
			PLAN,
			"src/b.ts",
		]);
	});

	it("reads only the plan file, not a ticket file that has a Plan", () => {
		const result = run(["src/b.ts"], {
			baseTickets: () =>
				new Map([
					["Docs/tickets/backlog/T-200-example.md", plan(["src/b.ts"])],
					[PLAN, plan(["src/a.ts"])],
				]),
		});
		expect(result.ok).toBe(false);
	});

	it.each([
		"feat/m-pipeline/t-200-example",
		"fix/m-bug/t-200-example",
		"t-200-example",
	])("fails %s with no plan on the base", (headBranch) => {
		const result = run(["src/a.ts"], {
			headBranch,
			baseTickets: () =>
				new Map([
					["Docs/tickets/backlog/T-200-example.md", plan(["src/a.ts"])],
				]),
		});
		expect(result.failures).toEqual([
			`${PLAN}: not on the base branch. Stop and tell the orchestrator, or widen the plan on develop.`,
		]);
	});

	it.each([
		["Priority: P1\n", /no ## Plan section/],
		["## Plan\n", /lists no paths/],
	])("fails a plan file holding %j", (content, message) => {
		const result = run([], { baseTickets: () => new Map([[PLAN, content]]) });
		expect(result.ok).toBe(false);
		expect(result.failures[0]).toMatch(message);
	});

	it("passes a branch that names no ticket", () => {
		const result = run(["src/b.ts"], { headBranch: "chore/plans" });
		expect(result.ok).toBe(true);
	});
});

describe("scope-guard CLI with tickets on GitHub", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	const budget = (ticketSource: string) =>
		JSON.stringify({
			...JSON.parse(
				readFileSync(
					resolve(__dirname, "../../../Docs/tickets/budget.json"),
					"utf-8",
				),
			),
			ticketSource,
		});

	it("takes the setting and the plan from the base branch", () => {
		repo = gitFixture();
		const base = repo.commit({
			"Docs/tickets/budget.json": budget("issues"),
			"Docs/tickets/plans/T-200.md": "## Plan\n**Files in scope:**\n- a.ts\n",
		});
		repo.commit({
			"Docs/tickets/budget.json": budget("files"),
			"Docs/tickets/plans/T-200.md": "## Plan\n**Files in scope:**\n- **\n",
			"b.ts": "b",
		});

		const result = spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "scope-guard.ts"), base, "feat/m/t-200-x", "develop"],
			{ encoding: "utf-8", env: { ...process.env, GUARD_REPO_ROOT: repo.dir } },
		);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain("b.ts is outside");
		expect(result.stderr).toContain("Docs/tickets/plans/T-200.md is outside");
	}, 30_000);
});

describe.each(["files", "issues"] as const)(
	"runScopeGuard on a branch with no ticket number (%s)",
	(ticketSource) => {
		const run = (headBranch: string) =>
			runScopeGuard(
				deps({
					headBranch,
					ticketSource: () => ticketSource,
					baseTickets: () =>
						new Map([
							[
								"Docs/tickets/plans/T-900.md",
								"## Plan\n**Files in scope:**\n- a.ts\n",
							],
						]),
				}),
			);

		it("passes a feat/ branch with one warning naming the expected form", () => {
			const result = run("feat/m-x/no-ticket");
			expect(result.ok).toBe(true);
			expect(result.warnings).toHaveLength(1);
			expect(result.warnings[0]).toContain('"feat/m-x/no-ticket"');
			expect(result.warnings[0]).toContain("feat/<milestone>/t-###-<slug>");
		});

		it.each([
			"feat/m-x/t-900-y",
			"chore/no-ticket",
			"tickets/shift-bookkeeping",
			"gates/g-900",
		])("gives %s no warning", (headBranch) => {
			expect(run(headBranch).warnings).toEqual([]);
		});
	},
);

describe("scope-guard CLI on a branch with no ticket number", () => {
	let repo: ReturnType<typeof gitFixture>;
	afterEach(() => repo.remove());

	const run = (headBranch: string, githubActions: string) => {
		repo = gitFixture();
		const base = repo.commit({ "a.ts": "a" });
		return spawnSync(
			resolve(__dirname, "../node_modules/.bin/tsx"),
			[resolve(__dirname, "scope-guard.ts"), base, headBranch, "develop"],
			{
				encoding: "utf-8",
				env: {
					...process.env,
					GUARD_REPO_ROOT: repo.dir,
					GITHUB_ACTIONS: githubActions,
				},
			},
		);
	};

	it("annotates the PR on GitHub, escaping the branch name", () => {
		const result = run("feat/100%0A::error::x\r\n::error::y", "true");
		expect(result.status).toBe(0);
		const lines = `${result.stdout}${result.stderr}`.split(/\r|\n/);
		const annotations = lines.filter((line) => line.startsWith("::"));
		expect(annotations).toHaveLength(1);
		expect(annotations[0]).toMatch(/^::warning::/);
		expect(annotations[0]).toContain("feat/100%250A::error::x%0D%0A::error::y");
	}, 30_000);

	it("prints a plain warning outside GitHub", () => {
		const result = run("feat/no-ticket", "");
		expect(result.status).toBe(0);
		expect(result.stderr).toContain('⚠️  Branch "feat/no-ticket"');
		expect(result.stdout).not.toContain("::warning::");
	}, 30_000);
});
