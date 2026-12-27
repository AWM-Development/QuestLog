// Fails when knip finds unused code that knip-baseline.json doesn't list, or
// when the baseline lists something that no longer occurs.
// knip runs twice. The second pass leaves tests out, so it sees an export or
// file that only its own test uses.
// Unlike the guards in ci-run.sh this runs from the PR's own checkout: what it
// judges is the PR's tree under the PR's knip.jsonc and baseline.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

export const BASELINE_FILE = "knip-baseline.json";
const CONFIG_FILE = "knip.jsonc";
const UPDATE_COMMAND = "pnpm dead-code:check --update";

export interface Finding {
	/** A knip issue type, e.g. "exports", "files", "dependencies". */
	type: string;
	file: string;
	name: string;
}

export interface DeadCodeDeps {
	/**
	 * Each pass's stdout: the `--reporter json` line, then `{"processed":n}`.
	 * Throws if knip can't run.
	 */
	knipRuns: () => string[];
	readBaseline: () => string | null;
	writeBaseline: (content: string) => void;
}

export interface DeadCodeResult {
	ok: boolean;
	lines: string[];
}

interface KnipItem {
	name: string;
	namespace?: string;
}

const LABELS: Record<string, string> = {
	files: "unused file",
	exports: "unused export",
	types: "unused exported type",
	nsExports: "unused export in namespace",
	nsTypes: "unused exported type in namespace",
	enumMembers: "unused enum member",
	namespaceMembers: "unused namespace member",
	duplicates: "duplicate export",
	dependencies: "unused dependency",
	devDependencies: "unused devDependency",
	optionalPeerDependencies: "unused optional peer dependency",
	unlisted: "unlisted dependency",
	binaries: "unlisted binary",
	unresolved: "unresolved import",
};

const key = (f: Finding) => JSON.stringify([f.type, f.file, f.name]);

// Code-unit order, so the file doesn't depend on the machine's locale.
function sortUnique(findings: Finding[]): Finding[] {
	const byKey = new Map(findings.map((f) => [key(f), f]));
	return [...byKey.keys()].sort().map((k) => byKey.get(k) as Finding);
}

const itemName = (item: KnipItem) =>
	item.namespace ? `${item.namespace}.${item.name}` : item.name;

export function parseKnipReport(json: string): Finding[] {
	const { issues } = JSON.parse(json) as {
		issues: Record<string, unknown>[];
	};
	const findings: Finding[] = [];
	for (const { file, ...byType } of issues) {
		for (const [type, items] of Object.entries(byType)) {
			// "owners" appears if the repo gains a CODEOWNERS file.
			if (type === "owners") continue;
			for (const item of items as (KnipItem | KnipItem[])[]) {
				// A duplicate export is a group of names for one value.
				const name = Array.isArray(item)
					? item.map(itemName).sort().join(", ")
					: itemName(item);
				findings.push({ type, file: file as string, name });
			}
		}
	}
	return sortUnique(findings);
}

/** The identities a baseline lists. Throws if it isn't a list of entries. */
export function baselineKeys(content: string): Set<string> {
	return new Set((JSON.parse(content) as Finding[]).map(key));
}

// Test support is only reached from tests, which the second pass leaves out.
const TEST_SUPPORT = [
	"**/test-helpers.ts",
	"**/test-utils.tsx",
	"**/testing/**",
	"apps/web/e2e/**",
	"packages/core/src/db/global-setup.ts",
];

export function parseKnipConfig(jsonc: string) {
	const { config, error } = ts.parseConfigFileTextToJson(CONFIG_FILE, jsonc);
	if (error) throw new Error(`could not parse ${CONFIG_FILE}`);
	return config;
}

/** knip.jsonc as the second pass reads it. */
export function productionConfig(jsonc: string): string {
	const config = parseKnipConfig(jsonc);
	return JSON.stringify({
		...config,
		// An export its own file uses isn't test-only.
		ignoreExportsUsedInFile: true,
		ignore: [...(config.ignore ?? []), ...TEST_SUPPORT],
	});
}

/** One pass's findings. Throws unless knip says it processed some files. */
function readRun(stdout: string): Finding[] {
	const [report = "", counts = "{}"] = stdout.trim().split("\n");
	const { processed } = JSON.parse(counts) as { processed?: number };
	if (!processed) {
		throw new Error("knip processed no files, so its result means nothing");
	}
	return parseKnipReport(report);
}

const entryLine = ({ type, file, name }: Finding) =>
	JSON.stringify({ type, file, name });

export function serializeBaseline(findings: Finding[]): string {
	const rows = sortUnique(findings).map((f) => `\t${entryLine(f)}`);
	return rows.length ? `[\n${rows.join(",\n")}\n]\n` : "[]\n";
}

function describeFinding({ type, file, name }: Finding): string {
	const label = LABELS[type] ?? type;
	return type === "files"
		? `   ${label} ${file}`
		: `   ${label} \`${name}\` in ${file}`;
}

/** The CLI's entry function: everything besides argv and exit wiring. */
export function runDeadCodeGuard(
	deps: DeadCodeDeps,
	args: string[],
): DeadCodeResult {
	const unknown = args.find((arg) => arg !== "--update");
	if (unknown) throw new Error(`unknown argument: ${unknown}`);
	const update = args.includes("--update");

	const current = sortUnique(deps.knipRuns().flatMap(readRun));
	const stored = deps.readBaseline();
	const creating = update && stored === null;
	const baseline = creating
		? current
		: (JSON.parse(stored ?? "[]") as Finding[]);

	const currentKeys = new Set(current.map(key));
	const baselineKeys = new Set(baseline.map(key));
	const added = current.filter((f) => !baselineKeys.has(key(f)));
	let stale = baseline.filter((f) => !currentKeys.has(key(f)));
	const lines: string[] = [];

	// Far likelier a broken run than every finding being fixed at once.
	if (current.length === 0 && baseline.length > 0) {
		return {
			ok: false,
			lines: [
				`❌ knip reported no findings at all, but ${BASELINE_FILE} lists ${baseline.length}. Check ${CONFIG_FILE}. If they really are all fixed, replace the file's content with [].`,
			],
		};
	}

	if (creating || (update && stale.length > 0)) {
		const kept = baseline.filter((f) => currentKeys.has(key(f)));
		deps.writeBaseline(serializeBaseline(kept));
		lines.push(
			`Wrote ${BASELINE_FILE}: ${kept.length} entries, ${stale.length} removed.`,
		);
		stale = [];
	}

	if (added.length > 0) {
		lines.push(
			`❌ ${added.length} new ${added.length === 1 ? "finding" : "findings"} not in ${BASELINE_FILE}:`,
			...added.map(describeFinding),
			"Delete it, drop its `export` if only that file uses it, or use it. If it is a real entry point knip can't see, declare it in knip.jsonc.",
			`If it has to stay unused, add its line to ${BASELINE_FILE} by hand. That shows in the PR diff, so say why in the description:`,
			...added.map((f) => `   ${entryLine(f)}`),
		);
	}
	if (stale.length > 0) {
		lines.push(
			`❌ ${stale.length} ${stale.length === 1 ? "entry" : "entries"} in ${BASELINE_FILE} no longer ${stale.length === 1 ? "occurs" : "occur"}:`,
			...stale.map(describeFinding),
			`Run \`${UPDATE_COMMAND}\` and commit ${BASELINE_FILE}. It only removes entries.`,
		);
	}

	const ok = added.length === 0 && stale.length === 0;
	if (ok) {
		lines.push(
			`✅ Dead-code guard passed — no new findings (${current.length} in ${BASELINE_FILE}).`,
		);
	}
	return { ok, lines };
}

// The second pass reports only code: tests leaving makes devDependencies look
// unused.
const PRODUCTION_ARGS = ["--production", "--include", "files,exports,types"];

function realDeps(repoRoot: string): DeadCodeDeps {
	const baselinePath = join(repoRoot, BASELINE_FILE);
	const scratch = join(repoRoot, "node_modules/.cache/dead-code-guard");
	// knip --reporter json doesn't say how many files it read.
	const countReporter = join(scratch, "count.mjs");
	const productionPath = join(scratch, "knip.production.json");
	const knip = (config: string, args: string[]) =>
		execFileSync(
			"pnpm",
			[
				"exec",
				"knip",
				// Explicit, or a knip.json beside it would take its place.
				"--config",
				config,
				"--reporter",
				"json",
				"--reporter",
				countReporter,
				"--no-exit-code",
				...args,
			],
			{ cwd: repoRoot, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 },
		);
	return {
		knipRuns: () => {
			mkdirSync(scratch, { recursive: true });
			writeFileSync(
				countReporter,
				"export default ({ counters }) => console.log(JSON.stringify(counters));\n",
			);
			writeFileSync(
				productionPath,
				productionConfig(readFileSync(join(repoRoot, CONFIG_FILE), "utf-8")),
			);
			return [knip(CONFIG_FILE, []), knip(productionPath, PRODUCTION_ARGS)];
		},
		readBaseline: () =>
			existsSync(baselinePath) ? readFileSync(baselinePath, "utf-8") : null,
		writeBaseline: (content) => writeFileSync(baselinePath, content),
	};
}

if (isEntryPoint(import.meta.url)) {
	const { ok, lines } = runDeadCodeGuard(
		realDeps(resolveRepoRoot()),
		process.argv.slice(2),
	);
	console.log(lines.join("\n"));
	process.exit(ok ? 0 : 1);
}
