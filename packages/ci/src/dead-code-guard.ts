// Fails when knip finds unused code that knip-baseline.json doesn't list, or
// when the baseline lists something that no longer occurs.
// Unlike the guards in ci-run.sh this runs from the PR's own checkout: what it
// judges is the PR's tree under the PR's knip.jsonc and baseline.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

const BASELINE_FILE = "knip-baseline.json";
const UPDATE_COMMAND = "pnpm dead-code:check --update";

export interface Finding {
	/** A knip issue type, e.g. "exports", "files", "dependencies". */
	type: string;
	file: string;
	name: string;
}

export interface DeadCodeDeps {
	/** Stdout of `knip --reporter json`. Throws if knip can't run. */
	knipReport: () => string;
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

	const current = parseKnipReport(deps.knipReport());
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

function realDeps(repoRoot: string): DeadCodeDeps {
	const baselinePath = join(repoRoot, BASELINE_FILE);
	return {
		knipReport: () =>
			execFileSync(
				"pnpm",
				["exec", "knip", "--reporter", "json", "--no-exit-code"],
				{
					cwd: repoRoot,
					encoding: "utf-8",
					maxBuffer: 64 * 1024 * 1024,
				},
			),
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
