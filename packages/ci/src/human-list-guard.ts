// Fails a PR into develop that touches Alex's must-approve list
// (Docs/AUTOPILOT_MANDATE.md § 6) until Alex adds APPROVAL_LABEL.
// Same layout as scope-guard.ts.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
	BASELINE_FILE,
	baselineKeys,
	parseKnipConfig,
} from "./dead-code-guard.js";
import {
	type ChangedFile,
	gitChangedFiles,
	gitLinkedPaths,
	isEntryPoint,
	readFileAtRef,
	readRepoFile,
	resolveRepoRoot,
} from "./guard-utils.js";
import { planPath, ticketConfigAt } from "./issues.js";
import { type ContractTool, breakingChanges } from "./mcp-contract.js";
import { BRANCH_TICKET_RE } from "./scope-guard.js";

export const APPROVAL_LABEL = "alex-approved";

export type HumanListRule =
	| "migrations"
	| "auth-and-secrets"
	| "mcp-breaking"
	| "factory-controls";

export interface RuleMatch {
	rule: HumanListRule;
	file: string;
	detail: string;
}

/** The GitHub API fields an approval is judged on. */
export interface ApprovalEvidence {
	/** `GET /repos/{repo}/issues/{pr}/events` entries. */
	labelEvents: {
		event: string;
		created_at: string;
		label?: { name: string };
	}[];
	/** human-list.yml pull_request runs on this PR's head branch. */
	runs: { head_sha: string; created_at: string; display_title: string }[];
}

export interface HumanListDeps {
	baseBranchName: string;
	labels: string[];
	/** Must report a rename as delete + add, so moving a file off the list still matches. */
	changedFiles: () => ChangedFile[];
	readFile: (path: string) => string | null;
	/** The file as it was at the merge base, or null if it didn't exist. */
	readBaseFile: (path: string) => string | null;
	/** The added and removed lines of a changed file. */
	changedLines: (path: string) => string[];
	/** Symlinks and submodules added or changed. */
	linkedPaths: () => string[];
	headSha: string;
	prNumber: string;
	/** Throws if the API can't answer. */
	approvalEvidence: () => ApprovalEvidence;
	/** Breaking changes to the committed MCP contract snapshot. */
	mcpContractBreakingChanges: () => RuleMatch[];
	/** Where the base branch reads tickets from; files when not given. */
	ticketSource?: () => "files" | "issues";
	/** The PR's head branch name, which names its ticket. */
	headBranch?: string;
	/** Whether the base branch has this ticket's committed plan. */
	hasBasePlan?: (id: string) => boolean;
}

export interface HumanListResult {
	/** A guard that couldn't run or read what it needs throws: it has none. */
	outcome: "passed" | "waiting";
	ok: boolean;
	approved: boolean;
	matches: RuleMatch[];
	/** Why a label that is present doesn't count. */
	approvalProblem?: string;
}

const MIGRATION_RE = /(^|\/)migrations\/.*\.sql$/i;

const DESTRUCTIVE_SQL: [string, RegExp][] = [
	["DROP", /\bDROP\b/i],
	["RENAME", /\bRENAME\b/i],
	[
		"ALTER COLUMN ... TYPE",
		/\bALTER\s+(COLUMN\s+)?[\w$]+\s+(SET\s+DATA\s+)?TYPE\b/i,
	],
	["SET NOT NULL", /\bSET\s+NOT\s+NULL\b/i],
	["DELETE", /\bDELETE\b/i],
	["TRUNCATE", /\bTRUNCATE\b/i],
	["UPDATE", /\bUPDATE\b/i],
];

const SQL_TOKEN_RE =
	/--[^\n]*|\/\*[\s\S]*?\*\/|\$(?<tag>[A-Za-z_]\w*|)\$(?<body>[\s\S]*?)\$\k<tag>\$|\b[eE]'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|"(?:""|[^"])*"/g;

// Blanks comments, quoted identifiers and string literals. A dollar-quoted
// DO or function body is code, so it is kept and blanked the same way.
function sqlCode(sql: string, keepStrings: boolean): string {
	return sql.replace(SQL_TOKEN_RE, (token: string, ...args) => {
		const { body } = args.at(-1) as { body?: string };
		if (body !== undefined) {
			const before = sql.slice(0, args.at(-3) as number);
			if (/\b(DO(\s+LANGUAGE\s+\w+)?|AS|EXECUTE)\s*$/i.test(before)) {
				return ` ${sqlCode(body, keepStrings)} `;
			}
		}
		if (token.startsWith('"')) return "q";
		if (token.startsWith("-") || token.startsWith("/")) return " ";
		return keepStrings ? token : "''";
	});
}

/** Names the first destructive statement in a migration, or null. Ignores comments, quoted identifiers, string literals (unless the file runs dynamic SQL), foreign keys' ON DELETE/UPDATE actions, upserts and trigger events. */
export function destructiveSql(sql: string): string | null {
	const dynamic = /\bEXECUTE\b(?!\s+(FUNCTION|PROCEDURE))/i.test(sql);
	const code = sqlCode(sql, dynamic)
		.replace(
			/\bON\s+(DELETE|UPDATE)\s+(CASCADE|RESTRICT|NO\s+ACTION|SET\s+NULL|SET\s+DEFAULT)\b/gi,
			" ",
		)
		.replace(/\bDO\s+UPDATE\b/gi, " ")
		.replace(
			/\b(BEFORE|AFTER|INSTEAD\s+OF)\s+(INSERT|UPDATE|DELETE|TRUNCATE)(\s+(OR|OF)\s+\w+(\s*,\s*\w+)*)*\s+ON\b/gi,
			" ",
		);
	return DESTRUCTIVE_SQL.find(([, re]) => re.test(code))?.[0] ?? null;
}

const AUTH_PATHS: RegExp[] = [
	/^apps\/server\/src\/routes\/[^/]*auth[^/]*$/,
	// The bearer-token check (requireBearerToken).
	/^apps\/server\/src\/routes\/mcp-http\.routes\./,
	/^packages\/core\/src\/services\/[^/]*oauth[^/]*$/,
	/^(apps|packages)\/.*web[-_]?session/i,
	/^apps\/server\/src\/lib\/(attempt-limiter|client-address)\./,
	/(^|\/)\.env[^/]*$/,
	/^deploy\//,
	/(^|\/)fly[^/]*\.toml$/,
];

const TEST_ONLY_RE =
	/\.(test|spec)\.[tj]sx?$|(^|\/)(__tests__|__fixtures__|test-fixtures)\/|(^|\/)test-helpers\.ts$/;

// These files hold too much else to list by path: only their access-control
// lines count.
const SERVER_WIRING_RE = /^apps\/server\/src\/(server|trpc)\.ts$/;
const ACCESS_CONTROL_RE =
	/requireBearerToken|preHandler|addHook|cors|origin|passphrase|trustProxy|signInLimiter/i;

const FACTORY_PATHS: RegExp[] = [
	/^\.github\//,
	/^\.claude\/(?!rules\/)/,
	/^packages\/ci\//,
	// The shift budget code.
	/^packages\/core\/src\/usage-capture\//,
	// The MCP contract tests. The snapshot is left out: the contract check
	// itself judges what changes in it.
	/^packages\/mcp\/src\/contract\/(?!tools\.snapshot\.json$)/,
	/^apps\/mcp-stdio\/src\/contract\.test\.ts$/,
	/^(packages\/mcp|apps\/mcp-stdio)\/vitest\.config\.ts$/,
	// These change what git shows of a PR.
	/(^|\/)\.git(attributes|modules)$/,
	/^scripts\/(ci-|.*(shift|budget))/,
	/^scripts\/(merge-pr|watch-dev)\.sh$/,
	/^Docs\/tickets\/budget\.json$/,
	/^scripts\/(db-readiness|test-db-names|hook-timing|provision-lane-db|reap-worktree)\.sh$/,
	/^turbo\.json$/,
	/^knip\.jsonc$/,
	/^(Docs\/)?[^/]*budget[^/]*\.(json|ya?ml|toml|md)$/i,
	/(^|\/)(AGENTS|CLAUDE|REVIEW|AUTOPILOT_MANDATE|EXECUTOR_ROUTINE|TICKET_SPEC|GATE_SPEC)\.md$/,
];

// A new script controls nothing until something that runs uses it: a change to a
// guard, hook or shift script is itself on the list, and one to any other script
// keeps the new file on it. Only plain names directly in src/: a config file, a
// .js or a folder can be picked up without any other file changing.
const NEW_CI_SCRIPT_RE = /^packages\/ci\/src\/[a-z0-9-]+(\.test)?\.ts$/;

const CONTRACT_TEST = "packages/mcp/src/contract/contract.test.ts";
const NO_INPUT_LIST_RE =
	/(const TOOLS_WITHOUT_INPUT = \[\n)((?:\t"\w+",\n)*)\];/;

const MCP_SOURCE_RE = /^packages\/mcp\/src\/(?!.*\.test\.ts$).*\.ts$/;
const REGISTER_TOOL_RE = /\bregisterTool\(\s*(["'`])([^"'`]+)\1/g;

function toolNames(content: string | null): string[] {
	const code = (content ?? "").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
	return [...code.matchAll(REGISTER_TOOL_RE)].map((m) => m[2] as string);
}

function migrationMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	return changed
		.filter((f) => MIGRATION_RE.test(f.path))
		.flatMap((f) => {
			const detail =
				f.status === "added"
					? destructiveSql(deps.readFile(f.path) ?? "")
					: `existing migration ${f.status}`;
			return detail ? [{ rule: "migrations", file: f.path, detail }] : [];
		}) as RuleMatch[];
}

function pathMatches(
	changed: ChangedFile[],
	rule: HumanListRule,
	patterns: RegExp[],
): RuleMatch[] {
	return changed
		.filter((f) => patterns.some((re) => re.test(f.path)))
		.map((f) => ({ rule, file: f.path, detail: f.status }));
}

function wiringMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	return changed
		.filter(
			(f) =>
				SERVER_WIRING_RE.test(f.path) &&
				deps.changedLines(f.path).some((l) => ACCESS_CONTROL_RE.test(l)),
		)
		.map((f) => ({
			rule: "auth-and-secrets",
			file: f.path,
			detail: "access-control line changed",
		}));
}

// Dependency edits in these package.json files merge on their own; scripts run CI.
const SCRIPTS_PACKAGE_RE = /^((apps|packages)\/[^/]+\/)?package\.json$/;

function scriptsMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	const scripts = (content: string | null) => {
		try {
			return JSON.stringify(JSON.parse(content ?? "{}").scripts ?? {});
		} catch {
			return null;
		}
	};
	return changed
		.filter((f) => SCRIPTS_PACKAGE_RE.test(f.path))
		.flatMap(({ path: file }): RuleMatch[] => {
			const head = scripts(deps.readFile(file));
			if (head !== null && head === scripts(deps.readBaseFile(file))) return [];
			return [{ rule: "factory-controls", file, detail: '"scripts" changed' }];
		});
}

// Removing baseline entries merges on its own; adding one excuses dead code.
function deadCodeMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	if (!changed.some((f) => f.path === BASELINE_FILE)) return [];
	let detail: string;
	try {
		const base = baselineKeys(deps.readBaseFile(BASELINE_FILE) ?? "[]");
		const head = baselineKeys(deps.readFile(BASELINE_FILE) ?? "[]");
		const added = [...head].filter((k) => !base.has(k)).length;
		if (added === 0) return [];
		detail = `${added} dead-code baseline ${added === 1 ? "entry" : "entries"} added`;
	} catch {
		detail = "dead-code baseline could not be read";
	}
	return [{ rule: "factory-controls", file: BASELINE_FILE, detail }];
}

// Compared across all changed files, so moving a tool between files is fine.
function mcpMatches(changed: ChangedFile[], deps: HumanListDeps): RuleMatch[] {
	const sources = changed.filter((f) => MCP_SOURCE_RE.test(f.path));
	const headNames = new Set(
		sources.flatMap((f) => toolNames(deps.readFile(f.path))),
	);
	return sources.flatMap((f) =>
		toolNames(deps.readBaseFile(f.path))
			.filter((name) => !headNames.has(name))
			.map((name) => ({
				rule: "mcp-breaking" as const,
				file: f.path,
				detail: `tool "${name}" removed`,
			})),
	);
}

const CONTRACT_SNAPSHOT = "packages/mcp/src/contract/tools.snapshot.json";

/**
 * Whether the contract test only gains new tools that publish no input. That
 * they take none is checked by that test, which this keeps from changing.
 */
function onlyListsNewTools({ readFile, readBaseFile }: HumanListDeps): boolean {
	const parse = (content: string | null) => {
		const list = content?.match(NO_INPUT_LIST_RE)?.[2];
		return list === undefined
			? null
			: {
					names: [...list.matchAll(/"(\w+)"/g)].map((m) => m[1] as string),
					rest: content?.replace(NO_INPUT_LIST_RE, "$1];"),
				};
	};
	const before = parse(readBaseFile(CONTRACT_TEST));
	const after = parse(readFile(CONTRACT_TEST));
	if (!before || !after || before.rest !== after.rest) return false;
	const gained = after.names.filter((name) => !before.names.includes(name));
	if (gained.length === 0 || before.names.some((n) => !after.names.includes(n)))
		return false;
	try {
		const tools = (content: string | null) =>
			new Map(
				(JSON.parse(content ?? "") as ContractTool[]).map((t) => [t.name, t]),
			);
		const old = tools(readBaseFile(CONTRACT_SNAPSHOT));
		const now = tools(readFile(CONTRACT_SNAPSHOT));
		return gained.every((name) => {
			const schema = now.get(name)?.inputSchema as
				| { properties?: object }
				| undefined;
			return (
				!old.has(name) &&
				schema !== undefined &&
				Object.keys(schema.properties ?? {}).length === 0
			);
		});
	} catch {
		return false;
	}
}

const KNIP_CONFIG = "knip.jsonc";

/** The packages/ci entries of a knip config, one per file, and all the rest. */
function ciEntries(content: string | null) {
	const config = structuredClone(parseKnipConfig(content ?? ""));
	const workspace = config.workspaces["packages/ci"];
	const entries = (workspace.entry as string[]).flatMap((entry) => {
		const [, before, names, after] = entry.match(/^(.*)\{(.*)\}(.*)$/) ?? [];
		return names === undefined
			? [entry]
			: names.split(",").map((name) => `${before}${name}${after}`);
	});
	workspace.entry = [];
	return { entries: new Set(entries), rest: config };
}

/**
 * Whether knip.jsonc only gains entries for these new packages/ci scripts. knip
 * has its own parser, so the text is compared too: without the scripts' names,
 * only commas and spacing may differ.
 */
function onlyListsScripts(
	scripts: ChangedFile[],
	{ readFile, readBaseFile }: HumanListDeps,
): boolean {
	const added = scripts.map((f) => `${f.path.replace(/^packages\/ci\//, "")}!`);
	const names = scripts.map((f) => f.path.match(/([^/]+)\.ts$/)?.[1]).join("|");
	const spelled = new RegExp(
		`"src/(?:${names})\\.ts!"|(?<![\\w-])(?:${names})(?![\\w-])`,
		"g",
	);
	const bare = (text: string) => text.replace(/[ \t\n,]/g, "");
	try {
		const base = readBaseFile(KNIP_CONFIG);
		const head = readFile(KNIP_CONFIG);
		if (bare(base ?? "") !== bare((head ?? "").replace(spelled, ""))) {
			return false;
		}
		const before = ciEntries(base);
		const after = ciEntries(head);
		const gained = [...after.entries].filter((e) => !before.entries.has(e));
		return (
			gained.length > 0 &&
			gained.every((entry) => added.includes(entry)) &&
			[...before.entries].every((entry) => after.entries.has(entry)) &&
			isDeepStrictEqual(before.rest, after.rest)
		);
	} catch {
		return false;
	}
}

function factoryMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	const changesAScript = changed.some(
		(f) => f.status !== "added" && f.path.startsWith("scripts/"),
	);
	const isUnusedScript = (f: ChangedFile) =>
		f.status === "added" && NEW_CI_SCRIPT_RE.test(f.path) && !changesAScript;
	const unusedScripts = changed.filter(isUnusedScript);
	return pathMatches(
		changed.filter(
			(f) =>
				!unusedScripts.includes(f) &&
				!(f.path === KNIP_CONFIG && onlyListsScripts(unusedScripts, deps)) &&
				!(f.path === CONTRACT_TEST && onlyListsNewTools(deps)),
		),
		"factory-controls",
		FACTORY_PATHS,
	);
}

/** Compares the snapshot at the PR's base with its head. Fails closed once the base has one. */
export function mcpContractMatches(
	readBaseFile: HumanListDeps["readBaseFile"],
	readFile: HumanListDeps["readFile"],
): RuleMatch[] {
	const match = (detail: string): RuleMatch => ({
		rule: "mcp-breaking",
		file: CONTRACT_SNAPSHOT,
		detail,
	});
	const base = readBaseFile(CONTRACT_SNAPSHOT);
	if (base === null) return [];
	const head = readFile(CONTRACT_SNAPSHOT);
	if (head === null) return [match("snapshot removed")];
	try {
		return breakingChanges(JSON.parse(base), JSON.parse(head)).map((c) =>
			match(`tool "${c.tool}": ${c.change}`),
		);
	} catch {
		return [match("snapshot could not be read")];
	}
}

/**
 * Null if the label was added while the PR was at headSha, else why not. The
 * approved commit comes only from the run the label itself started, known by
 * human-list.yml's run-name: a conflicted PR, a skip-ci head or a deleted run
 * leaves none, and a later push's run must not stand in for it.
 */
export function decideApproval(
	headSha: string,
	prNumber: string,
	{ labelEvents, runs }: ApprovalEvidence,
): string | null {
	const redo =
		"Alex: remove the label and add it again once the PR has no conflicts.";
	// The API lists events oldest first, and the sort keeps that order on ties.
	const latest = labelEvents
		.filter(
			(e) =>
				(e.event === "labeled" || e.event === "unlabeled") &&
				e.label?.name === APPROVAL_LABEL,
		)
		.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
		.at(-1);
	if (latest?.event !== "labeled") {
		return `The events don't show the label as added. ${redo}`;
	}
	const title = `human-list labeled ${APPROVAL_LABEL} #${prNumber}`;
	const run = runs
		.filter(
			(r) =>
				r.display_title === title &&
				Date.parse(r.created_at) >= Date.parse(latest.created_at),
		)
		.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
		.at(-1);
	if (!run) return `Adding the label started no run. ${redo}`;
	return run.head_sha === headSha
		? null
		: `The label approved ${run.head_sha}, but the PR is now at ${headSha}. ${redo}`;
}

// Thrown: an approval that can't be read is a broken guard, not a waiting PR.
function approvalProblem(deps: HumanListDeps): string | null {
	try {
		return decideApproval(deps.headSha, deps.prNumber, deps.approvalEvidence());
	} catch (error) {
		throw new Error(
			`Could not check which commit was approved: ${(error as Error).message}`,
			{ cause: error },
		);
	}
}

const PLANS_DIR = "Docs/tickets/plans/";
const DOC_RE = /^Docs\/.*\.md$/;

// With tickets on GitHub, the committed plan is what holds a PR to its scope.
function planMatches(changed: ChangedFile[], deps: HumanListDeps): RuleMatch[] {
	if (deps.ticketSource?.() !== "issues") return [];
	const match = (file: string, detail: string): RuleMatch => ({
		rule: "factory-controls",
		file,
		detail,
	});
	// Thrown, so no label clears it: without the branch the ticket is unknown.
	if (!deps.headBranch) throw new Error("HEAD_REF is not set");
	const number = deps.headBranch.match(BRANCH_TICKET_RE)?.[1];
	const id = number ? `T-${number}` : undefined;
	const unplanned =
		id && !deps.hasBasePlan?.(id)
			? [match(planPath(id), "no plan on the base branch")]
			: [];
	const withCode = changed.some((f) => !DOC_RE.test(f.path))
		? changed
				.filter((f) => f.path.startsWith(PLANS_DIR))
				.map((f) => match(f.path, "plan changed alongside code"))
		: [];
	return [...unplanned, ...withCode];
}

export function runHumanListGuard(deps: HumanListDeps): HumanListResult {
	// PRs into main are releases, which only Alex merges.
	if (deps.baseBranchName !== "develop") {
		return { outcome: "passed", ok: true, approved: false, matches: [] };
	}
	const changed = deps.changedFiles();
	const matches = [
		...migrationMatches(changed, deps),
		...pathMatches(
			changed.filter((f) => !TEST_ONLY_RE.test(f.path)),
			"auth-and-secrets",
			AUTH_PATHS,
		),
		...wiringMatches(changed, deps),
		...mcpMatches(changed, deps),
		...deps.mcpContractBreakingChanges(),
		...factoryMatches(changed, deps),
		...scriptsMatches(changed, deps),
		...deadCodeMatches(changed, deps),
		...planMatches(changed, deps),
		// A link can stand in for a path the rules above name.
		...deps.linkedPaths().map((file): RuleMatch => {
			return { rule: "factory-controls", file, detail: "symlink or submodule" };
		}),
	];
	const result = (ok: boolean, approved = false) => ({
		outcome: ok ? ("passed" as const) : ("waiting" as const),
		ok,
		approved,
		matches,
	});
	if (matches.length === 0 || !deps.labels.includes(APPROVAL_LABEL)) {
		return result(matches.length === 0);
	}
	const problem = approvalProblem(deps);
	return problem === null
		? result(true, true)
		: { ...result(false), approvalProblem: problem };
}

function gitOutput(repoRoot: string, args: string[]): string {
	return execFileSync("git", args, {
		cwd: repoRoot,
		encoding: "utf-8",
		maxBuffer: 64 * 1024 * 1024,
	});
}

function env(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is not set`);
	return value;
}

/** Every item of a paginated GitHub API list, via `--jq` as one JSON value per line. */
export function ghList<T>(endpoint: string, jq: string): T[] {
	return execFileSync("gh", ["api", "--paginate", endpoint, "--jq", jq], {
		encoding: "utf-8",
		maxBuffer: 64 * 1024 * 1024,
	})
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => JSON.parse(line) as T);
}

function fetchApprovalEvidence(): ApprovalEvidence {
	// Judged against it: unset, any approval would look like an older commit's.
	env("HEAD_SHA");
	const repo = env("GITHUB_REPOSITORY");
	const headRepo = env("HEAD_REPO");
	const branch = encodeURIComponent(env("HEAD_REF"));
	return {
		labelEvents: ghList(
			`repos/${repo}/issues/${env("PR_NUMBER")}/events?per_page=100`,
			".[]",
		),
		runs: ghList<
			ApprovalEvidence["runs"][number] & {
				head_repository: { full_name: string } | null;
			}
		>(
			`repos/${repo}/actions/workflows/human-list.yml/runs?event=pull_request&branch=${branch}&per_page=100`,
			".workflow_runs[]",
		).filter((r) => r.head_repository?.full_name === headRepo),
	};
}

function realDeps(
	baseRef: string,
	baseBranchName: string,
	labels: string[],
): HumanListDeps {
	const repoRoot = resolveRepoRoot();
	const readFile = (path: string) => readRepoFile(repoRoot, path);
	const readBaseFile = (path: string) => {
		const base = gitOutput(repoRoot, ["merge-base", baseRef, "HEAD"]).trim();
		return readFileAtRef(repoRoot, base, path);
	};
	return {
		baseBranchName,
		labels,
		changedFiles: () => gitChangedFiles(repoRoot, baseRef, { noRenames: true }),
		readFile,
		readBaseFile,
		changedLines: (path) =>
			gitOutput(repoRoot, [
				"diff",
				"-U0",
				// Every file as text, whatever .gitattributes says.
				"--text",
				"--no-textconv",
				"--no-ext-diff",
				"--no-renames",
				`${baseRef}...HEAD`,
				"--",
				path,
			])
				.split("\n")
				.filter((l) => /^[+-](?!\+\+ |-- )/.test(l))
				.map((l) => l.slice(1)),
		linkedPaths: () => gitLinkedPaths(repoRoot, baseRef),
		headSha: process.env.HEAD_SHA ?? "",
		prNumber: process.env.PR_NUMBER ?? "",
		approvalEvidence: fetchApprovalEvidence,
		mcpContractBreakingChanges: () =>
			mcpContractMatches(readBaseFile, readFile),
		ticketSource: () => ticketConfigAt(repoRoot, baseRef).ticketSource,
		headBranch: process.env.HEAD_REF ?? "",
		// The tip of the base, where the scope guard reads it.
		hasBasePlan: (id) =>
			readFileAtRef(repoRoot, baseRef, planPath(id)) !== null,
	};
}

function printResult(result: HumanListResult): void {
	const log = result.ok ? console.log : console.error;
	for (const match of result.matches) {
		log(`${match.rule}: ${match.file} (${match.detail})`);
	}
	if (result.approvalProblem) {
		console.error(`❌ ${result.approvalProblem}`);
	} else if (!result.ok) {
		console.error(
			`❌ This PR is on Alex's must-approve list. Alex clears it by adding the "${APPROVAL_LABEL}" label.`,
		);
	} else {
		console.log(
			result.approved
				? `✅ Human-list guard passed — "${APPROVAL_LABEL}" label present.`
				: "✅ Human-list guard passed.",
		);
	}
}

if (isEntryPoint(import.meta.url)) {
	const baseRef = process.argv[2] ?? "origin/develop";
	const baseBranchName = process.argv[3] ?? "develop";
	// A release PR needs no labels, so it needs none named.
	const labels = JSON.parse(
		baseBranchName === "develop" ? env("PR_LABELS") : "[]",
	) as string[];
	const result = runHumanListGuard(realDeps(baseRef, baseBranchName, labels));
	printResult(result);
	// Last: a run that broke before here leaves no outcome.
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `outcome=${result.outcome}\n`);
	}
	process.exit(result.ok ? 0 : 1);
}
