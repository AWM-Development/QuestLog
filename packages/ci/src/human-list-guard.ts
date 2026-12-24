// Fails a PR into develop that touches Alex's must-approve list
// (Docs/AUTOPILOT_MANDATE.md § 6) until Alex adds APPROVAL_LABEL.
// Same layout as scope-guard.ts.
import { execFileSync } from "node:child_process";
import {
	type ChangedFile,
	gitChangedFiles,
	readRepoFile,
	resolveRepoRoot,
} from "./guard-utils.js";
import { findTicketFile } from "./scope-guard.js";

export const APPROVAL_LABEL = "alex-approved";

export type HumanListRule =
	| "migrations"
	| "auth-and-secrets"
	| "mcp-breaking"
	| "factory-controls"
	| "p0-ticket";

export interface RuleMatch {
	rule: HumanListRule;
	file: string;
	detail: string;
}

export interface HumanListDeps {
	baseBranchName: string;
	labels: string[];
	/** Must report a rename as delete + add, so moving a file off the list still matches. */
	changedFiles: () => ChangedFile[];
	readFile: (path: string) => string | null;
	/** The file as it was at the merge base, or null if it didn't exist. */
	readBaseFile: (path: string) => string | null;
	/** Hook for T-211: breaking changes its MCP contract test finds. */
	mcpContractBreakingChanges: () => RuleMatch[];
}

export interface HumanListResult {
	ok: boolean;
	approved: boolean;
	matches: RuleMatch[];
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

/** Names the first destructive statement in a migration, or null. Ignores comments, quoted identifiers, string literals (unless the file runs dynamic SQL) and foreign keys' ON DELETE/UPDATE actions. */
export function destructiveSql(sql: string): string | null {
	const dynamic = /\bEXECUTE\b(?!\s+(FUNCTION|PROCEDURE))/i.test(sql);
	const code = sql
		.replace(
			/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"/g,
			(token) => {
				if (token.startsWith("'")) return dynamic ? token : "''";
				return token.startsWith('"') ? "q" : " ";
			},
		)
		.replace(
			/\bON\s+(DELETE|UPDATE)\s+(CASCADE|RESTRICT|NO\s+ACTION|SET\s+NULL|SET\s+DEFAULT)\b/gi,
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

const FACTORY_PATHS: RegExp[] = [
	/^\.github\//,
	/^\.claude\/(?!rules\/)/,
	/^packages\/ci\//,
	/^scripts\/(ci-|.*(shift|budget))/,
	/^(Docs\/)?[^/]*budget[^/]*\.(json|ya?ml|toml|md)$/i,
	/(^|\/)(AGENTS|CLAUDE|REVIEW|AUTOPILOT_MANDATE|EXECUTOR_ROUTINE|TICKET_SPEC|GATE_SPEC)\.md$/,
];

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

function p0Matches(changed: ChangedFile[], deps: HumanListDeps): RuleMatch[] {
	const ticket = findTicketFile(changed);
	if (!ticket || !/^Priority:\s*P0\b/m.test(deps.readFile(ticket.path) ?? "")) {
		return [];
	}
	return [{ rule: "p0-ticket", file: ticket.path, detail: "Priority: P0" }];
}

export function runHumanListGuard(deps: HumanListDeps): HumanListResult {
	// PRs into main are releases, which only Alex merges.
	if (deps.baseBranchName !== "develop") {
		return { ok: true, approved: false, matches: [] };
	}
	const changed = deps.changedFiles();
	const matches = [
		...migrationMatches(changed, deps),
		...pathMatches(changed, "auth-and-secrets", AUTH_PATHS),
		...mcpMatches(changed, deps),
		...deps.mcpContractBreakingChanges(),
		...pathMatches(changed, "factory-controls", FACTORY_PATHS),
		...p0Matches(changed, deps),
	];
	const approved = deps.labels.includes(APPROVAL_LABEL);
	return { ok: approved || matches.length === 0, approved, matches };
}

function gitOutput(repoRoot: string, args: string[]): string {
	return execFileSync("git", args, {
		cwd: repoRoot,
		encoding: "utf-8",
		stdio: ["ignore", "pipe", "ignore"],
		maxBuffer: 64 * 1024 * 1024,
	});
}

function realDeps(
	baseRef: string,
	baseBranchName: string,
	labels: string[],
): HumanListDeps {
	const repoRoot = resolveRepoRoot();
	return {
		baseBranchName,
		labels,
		changedFiles: () => gitChangedFiles(repoRoot, baseRef, { noRenames: true }),
		readFile: (path) => readRepoFile(repoRoot, path),
		readBaseFile: (path) => {
			const base = gitOutput(repoRoot, ["merge-base", baseRef, "HEAD"]).trim();
			try {
				return gitOutput(repoRoot, ["show", `${base}:${path}`]);
			} catch {
				return null; // added by this PR
			}
		},
		mcpContractBreakingChanges: () => [],
	};
}

function printResult(result: HumanListResult): void {
	const log = result.ok ? console.log : console.error;
	for (const match of result.matches) {
		log(`${match.rule}: ${match.file} (${match.detail})`);
	}
	if (!result.ok) {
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

if (import.meta.url === `file://${process.argv[1]}`) {
	const baseRef = process.argv[2] ?? "origin/develop";
	const baseBranchName = process.argv[3] ?? "develop";
	const labels = JSON.parse(process.env.PR_LABELS || "[]") as string[];
	const result = runHumanListGuard(realDeps(baseRef, baseBranchName, labels));
	printResult(result);
	process.exit(result.ok ? 0 : 1);
}
