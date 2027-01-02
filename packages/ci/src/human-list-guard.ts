// Fails a PR into develop that touches Alex's must-approve list
// (Docs/AUTOPILOT_MANDATE.md § 6) until Alex adds APPROVAL_LABEL.
// Same layout as scope-guard.ts.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
	type ChangedFile,
	gitChangedFiles,
	gitLinkedPaths,
	isEntryPoint,
	readFileAtRef,
	readRepoFile,
	resolveRepoRoot,
} from "./guard-utils.js";
import { type ContractTool, breakingChanges } from "./mcp-contract.js";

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

// Path patterns are written in lower case and match this form of a path.
const spelled = (path: string) => path.normalize("NFKC").toLowerCase();
/** Exemptions apply only to a path written that way already. */
const isSpelled = (path: string) => path === spelled(path);
const UNUSUAL_PATH_RE = /[^\x20-\x7e]|["\\]/;

const MIGRATION_RE = /(^|\/)migrations\/.*\.sql$/;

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

const isTestFile = (path: string) => TEST_ONLY_RE.test(path);

// These files hold too much else to list by path: only their access-control
// lines count.
const SERVER_WIRING_RE = /^apps\/server\/src\/(server|trpc)\.ts$/;
const ACCESS_CONTROL_RE =
	/requireBearerToken|preHandler|addHook|cors|origin|passphrase|trustProxy|signInLimiter/i;

// The rules for merging and approval, the settings those steps load, the shift
// budget, and what proves an MCP change isn't breaking.
const FACTORY_PATHS: RegExp[] = [
	/^\.github\/(workflows|actions)\//,
	/(^|\/)\.claude\/agents\//,
	/(^|\/)\.codex(\/|$)/,
	/(^|\/)\.agents(\/skills(\/|$)|$)/,
	/(^|\/)agents\.override\.md$/,
	/^\.claude\/hooks\/(lib\/|(deny-[^/]*|shift-limits)\.sh$)/,
	/^scripts\/(merge-pr|ci-run|ci-human-list-guard|ci-human-list-status|start-shift)\.sh$/,
	// This guard, the merge script and every file they import, as a test checks.
	/^packages\/ci\/src\/(human-list-guard|merge-pr|guard-utils|issues|mcp-contract|pr-guard|pr-readiness|pulls)\.ts$/,
	/^packages\/ci\/package\.json$/,
	// The shift budget and its limits.
	/^packages\/core\/src\/usage-capture\//,
	/^docs\/tickets\/budget\.json$/,
	/(^|\/)(review|autopilot_mandate|executor_routine|quality_routine)\.md$/,
	// The MCP contract tests.
	/^packages\/mcp\/src\/contract\//,
	/^apps\/mcp-stdio\/src\/contract\.test\.ts$/,
	/^(packages\/mcp|apps\/mcp-stdio)\/vitest\.config\.ts$/,
	// Settings that Claude Code, tsx and pnpm load by themselves.
	/(^|\/)\.claude\/settings[^/]*\.json$/,
	/\/\.claude\/hooks\//,
	/^(tsconfig(\.base)?|packages\/ci\/tsconfig)\.json$/,
	/(^|\/)(\.npmrc|\.pnpmfile\.[^/]*|pnpm-workspace\.yaml|package\.(yaml|json5)|binding\.gyp)$/,
	// These change what git shows of a PR.
	/(^|\/)\.git(attributes|modules)$/,
	/(^|\/)node_modules(\/|$)/,
	/(^|\/)\.mcp\.json$/,
	// A file named like a folder that holds listed files.
	/^(docs(\/tickets)?|scripts|\.claude(\/(agents|hooks(\/lib)?))?|packages(\/(ci|core|mcp)(\/src(\/(contract|usage-capture))?)?)?)$/,
];

// Left out of the contract tests: the contract check itself judges what changes
// in it.
const CONTRACT_SNAPSHOT = "packages/mcp/src/contract/tools.snapshot.json";

const IMPLEMENTER = ".claude/agents/implementer.md";
// One plain `key: value` a line, so every reader agrees on what it says.
const PLAIN_FIELD_RE =
	/^([A-Za-z][A-Za-z-]*): [A-Za-z0-9](?:(?!:(?: |$))[ -~])*$/;

function isNamedImplementer(content: string | null): boolean {
	const lines = content?.match(/^---\n([\s\S]*?)\n---(\n|$)/)?.[1]?.split("\n");
	if (!lines?.includes("name: implementer")) return false;
	const keys = lines.map((line) => line.match(PLAIN_FIELD_RE)?.[1]);
	return !keys.includes(undefined) && new Set(keys).size === keys.length;
}

const CONTRACT_TEST = "packages/mcp/src/contract/contract.test.ts";
const NO_INPUT_LIST_RE =
	/(const TOOLS_WITHOUT_INPUT = \[\n)((?:\t"\w+",\n)*)\];/;

const MCP_SOURCE_RE = /^packages\/mcp\/src\/.*\.ts$/;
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
		.filter((f) => MIGRATION_RE.test(spelled(f.path)))
		.flatMap((f) => {
			let detail: string | null = `existing migration ${f.status}`;
			if (f.status === "added") {
				detail = isSpelled(f.path)
					? destructiveSql(deps.readFile(f.path) ?? "")
					: f.status;
			}
			return detail ? [{ rule: "migrations", file: f.path, detail }] : [];
		}) as RuleMatch[];
}

function pathMatches(
	changed: ChangedFile[],
	rule: HumanListRule,
	patterns: RegExp[],
): RuleMatch[] {
	return changed
		.filter((f) => patterns.some((re) => re.test(spelled(f.path))))
		.map((f) => ({ rule, file: f.path, detail: f.status }));
}

function wiringMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	return changed
		.filter(
			(f) =>
				SERVER_WIRING_RE.test(spelled(f.path)) &&
				(!isSpelled(f.path) ||
					deps.changedLines(f.path).some((l) => ACCESS_CONTROL_RE.test(l))),
		)
		.map((f) => ({
			rule: "auth-and-secrets",
			file: f.path,
			detail: isSpelled(f.path) ? "access-control line changed" : f.status,
		}));
}

const MANIFEST_RE = /^((apps|packages)\/[^/]+\/)?package\.json$/;
// `human-list-guard`, and the names pnpm runs by itself.
const HELD_SCRIPT_RE =
	/^(human-list-guard$|install$|prepare$|pre(?!view$)|post|pnpm:)/;

const DEPENDENCY_FIELDS = [
	"dependencies",
	"devDependencies",
	"optionalDependencies",
	"peerDependencies",
];

/**
 * The held parts of a manifest: scripts, in the root's also what pnpm reads, and
 * in core's its `tsx`. Empty if there is no file, null if unreadable.
 */
function heldParts(path: string, content: string | null): object | null {
	try {
		const manifest = JSON.parse(content ?? "{}");
		const scripts = Object.fromEntries(
			Object.entries(manifest.scripts ?? {}).filter(([name]) =>
				HELD_SCRIPT_RE.test(name),
			),
		);
		if (spelled(path) === "package.json") {
			const { pnpm, packageManager, resolutions } = manifest;
			return { scripts, pnpm, packageManager, resolutions };
		}
		if (spelled(path) === "packages/core/package.json") {
			const tsx = DEPENDENCY_FIELDS.map((field) => manifest[field]?.tsx);
			return { scripts, tsx };
		}
		return { scripts };
	} catch {
		return null;
	}
}

function scriptsMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	return changed
		.filter(
			({ path }) =>
				MANIFEST_RE.test(spelled(path)) &&
				// Held whole, by path.
				spelled(path) !== "packages/ci/package.json",
		)
		.flatMap(({ path: file }): RuleMatch[] => {
			const head = heldParts(file, deps.readFile(file));
			if (
				isSpelled(file) &&
				head !== null &&
				isDeepStrictEqual(head, heldParts(file, deps.readBaseFile(file)))
			) {
				return [];
			}
			return [
				{
					rule: "factory-controls",
					file,
					detail: "held script or setting changed",
				},
			];
		});
}

const quotable = (form: string) => `(?:${form}|'${form}')`;
// One part of a name or folder path: it can't start with a dot.
const PART = String.raw`[\w~-][\w.~-]*`;
const NAME = `(?:@${PART}/)?${PART}`;
const SEMVER = String.raw`\d+\.\d+\.\d+[\w.+-]*`;
const PEERS = String.raw`(?:\(${NAME}@${SEMVER}|\))*`;
// Starts with a version number, so it can't name another package.
const VERSION = `${SEMVER}${PEERS}`;
const DEPENDENCY = quotable(NAME);
const IMPORTER = quotable(String.raw`(?:\.|${PART}(?:/${PART})*)`);
const PACKAGE = quotable(`${NAME}@${SEMVER}`);
const SNAPSHOT = quotable(`${NAME}@${VERSION}`);
// The forms a line of pnpm-lock.yaml may take, by section; "" has no indent.
const LOCKFILE_FORMS: Record<string, string[]> = {
	"": ["lockfileVersion: '9\\.0'", "(settings|importers|packages|snapshots):"],
	settings: [" {2}[A-Za-z]+: (true|false)"],
	importers: [
		` {2}${IMPORTER}:(?: \\{\\})?`,
		" {4}(d|devD|optionalD)ependencies:",
		` {6}${DEPENDENCY}:`,
		" {8}specifier: \\S.*",
		` {8}version: '?${VERSION}'?`,
	],
	packages: [
		` {2}${PACKAGE}:`,
		" {4}resolution: \\{integrity: sha512-[\\w+/=]+\\}",
		" {4}(engines|cpu|os|libc|hasBin|deprecated): \\S.*",
		" {4}(peerDependencies|peerDependenciesMeta|bundledDependencies):",
		` {6}${DEPENDENCY}:(?: \\S.*)?`,
		" {8}optional: true",
		` {6}- ${DEPENDENCY}`,
	],
	snapshots: [
		` {2}${SNAPSHOT}:(?: \\{\\})?`,
		" {4}(dependencies|optionalDependencies|transitivePeerDependencies):",
		" {4}optional: true",
		` {6}${DEPENDENCY}: '?${VERSION}'?`,
		` {6}- ${DEPENDENCY}`,
	],
};
// A workspace link, allowed only under a workspace package's name.
const LINK_FORM = String.raw` {8}version: link:(\.\.\/)+((packages|apps)\/)?[\w-]+`;
const LINK_PARENT_RE = /^ {6}'@questlog\/[\w-]+':$/;

const LINE_VALUE_RE = /^ *(?:- |(?:'[^']*'|[^' ]+): )(.*)$/;
const QUOTED = "'(?:[^']|'')*'";
const FLOW_ITEM = `(?:${QUOTED}|[^\\s'"{}\\[\\]#&*!,][^'"{}\\[\\]#,]*)`;
const FLOW_PAIR = `[\\w-]+: ${FLOW_ITEM}`;
// A value that ends on its own line.
const CLOSED_VALUE_RE = new RegExp(
	`^(?:${QUOTED}|\\{(?:${FLOW_PAIR}(?:, ${FLOW_PAIR})*)?\\}|\\[(?:${FLOW_ITEM}(?:, ${FLOW_ITEM})*)?\\]|[^'"{}\\[\\]&*!|>].*)$`,
);

/** The lines of a lockfile in no expected form, each as its path of keys. */
function oddLines(content: string): string[][] {
	const open: { indent: number; line: string }[] = [];
	const odd: string[][] = [];
	for (const line of content.split("\n")) {
		if (!line) continue;
		const indent = line.length - line.trimStart().length;
		while ((open.at(-1)?.indent ?? -1) >= indent) open.pop();
		const parent = open.at(-1);
		open.push({ indent, line });
		const section = indent ? (open[0]?.line.replace(/:$/, "") ?? "") : "";
		const forms = Object.hasOwn(LOCKFILE_FORMS, section)
			? [...(LOCKFILE_FORMS[section] as string[])]
			: [];
		if (section === "importers" && LINK_PARENT_RE.test(parent?.line ?? "")) {
			forms.push(LINK_FORM);
		}
		const value = line.match(LINE_VALUE_RE)?.[1];
		if (
			// Not exactly one level below its parent.
			indent !== (parent ? parent.indent + 2 : 0) ||
			(value !== undefined && !CLOSED_VALUE_RE.test(value)) ||
			!forms.some((form) => new RegExp(`^${form}$`).test(line))
		) {
			odd.push(open.map((entry) => entry.line));
		}
	}
	return odd;
}

// Odd lines the base already has don't count, so an approved one holds no later PR.
function lockfileMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	return changed
		.filter((f) => spelled(f.path) === "pnpm-lock.yaml")
		.flatMap(({ path: file, status }): RuleMatch[] => {
			const match = (detail: string): RuleMatch[] => [
				{ rule: "factory-controls", file, detail },
			];
			const head = deps.readFile(file);
			if (status === "deleted" || !isSpelled(file) || head === null) {
				return match(status);
			}
			const known = new Set(
				oddLines(deps.readBaseFile(file) ?? "").map((keys) => keys.join("\n")),
			);
			const found = oddLines(head).find((keys) => !known.has(keys.join("\n")));
			if (!found) return [];
			const keys = found.map((line) => line.trim()).join(" > ");
			return match(`unusual lockfile entry: ${keys.slice(0, 200)}`);
		});
}

// Compared across all changed files, so moving a tool between files is fine.
function mcpMatches(changed: ChangedFile[], deps: HumanListDeps): RuleMatch[] {
	const sources = changed.filter(
		(f) =>
			MCP_SOURCE_RE.test(spelled(f.path)) &&
			!(isSpelled(f.path) && f.path.endsWith(".test.ts")),
	);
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

function factoryMatches(
	changed: ChangedFile[],
	deps: HumanListDeps,
): RuleMatch[] {
	const released = ({ path }: ChangedFile) =>
		path === CONTRACT_SNAPSHOT ||
		(path === CONTRACT_TEST && onlyListsNewTools(deps)) ||
		(path === IMPLEMENTER && isNamedImplementer(deps.readFile(path)));
	return pathMatches(
		changed.filter((f) => !released(f)),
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

export function runHumanListGuard(deps: HumanListDeps): HumanListResult {
	// PRs into main are releases, which only Alex merges.
	if (deps.baseBranchName !== "develop") {
		return { outcome: "passed", ok: true, approved: false, matches: [] };
	}
	const changed = deps.changedFiles();
	const matches = [
		...migrationMatches(changed, deps),
		...pathMatches(
			changed.filter((f) => !isTestFile(f.path)),
			"auth-and-secrets",
			AUTH_PATHS,
		),
		...wiringMatches(changed, deps),
		...mcpMatches(changed, deps),
		...deps.mcpContractBreakingChanges(),
		...factoryMatches(changed, deps),
		...scriptsMatches(changed, deps),
		...lockfileMatches(changed, deps),
		...changed
			.filter((f) => UNUSUAL_PATH_RE.test(f.path))
			.map((f): RuleMatch => {
				const detail = "unusual characters in the name";
				return { rule: "factory-controls", file: f.path, detail };
			}),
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
