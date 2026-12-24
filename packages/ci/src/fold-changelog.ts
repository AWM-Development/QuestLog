// Folds Docs/changelog.d/*.md into CHANGELOG.md for a release. The folder's
// rule is in its README.md. Dual-mode (.claude/rules/scripts.md Shape 1).
import {
	existsSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isEntryPoint, resolveRepoRoot } from "./guard-utils.js";

const FRAGMENT_DIR = "Docs/changelog.d";
const UNRELEASED = "## [Unreleased]";
const TICKET_NAME_RE = /^T-(\d+)([a-z]?)\.md$/;
const SLUG_NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*\.md$/;
const ENTRY_HEADING_RE =
	/^### (Added|Changed|Deprecated|Removed|Fixed|Security) — (\S+)$/;
const RESERVED_HEADING_RE = /^#{1,3}\s/;

export interface FoldOptions {
	repoRoot: string;
	version: string;
	date: string;
	dryRun: boolean;
}

export interface FoldResult {
	ok: boolean;
	output: string;
}

/** Why a fragment can't be folded, or null if it can. */
function fragmentProblem(name: string, content: string): string | null {
	if (!TICKET_NAME_RE.test(name) && !SLUG_NAME_RE.test(name)) {
		return "name must be T-###.md or a lowercase-slug.md";
	}
	const id = name.slice(0, -".md".length);
	const lines = content.trim().split("\n");
	if (!ENTRY_HEADING_RE.test(lines[0] ?? "")) {
		return `must start with "### Added — ${id}" (or Changed, Fixed, …)`;
	}
	let hasBody = true;
	for (const line of lines) {
		if (RESERVED_HEADING_RE.test(line)) {
			if (line.match(ENTRY_HEADING_RE)?.[2] !== id) {
				return `unexpected heading "${line}"`;
			}
			if (!hasBody) return "has a heading with no entry under it";
			hasBody = false;
		} else if (line.trim() !== "") {
			hasBody = true;
		}
	}
	return hasBody ? null : "has a heading with no entry under it";
}

/** Tickets by number, then slugs alphabetically. */
function compareNames(a: string, b: string): number {
	const left = a.match(TICKET_NAME_RE);
	const right = b.match(TICKET_NAME_RE);
	if (left && right) {
		return (
			Number(left[1]) - Number(right[1]) ||
			(left[2] ?? "").localeCompare(right[2] ?? "")
		);
	}
	if (left || right) return left ? -1 : 1;
	return a.localeCompare(b);
}

/**
 * Cuts a version section: the fragments, then whatever was under [Unreleased],
 * which is left empty.
 */
function cutVersion(
	changelog: string,
	entries: string[],
	version: string,
	date: string,
): string {
	const start = changelog.indexOf(`${UNRELEASED}\n`) + UNRELEASED.length + 1;
	const next = changelog.indexOf("\n## [", start - 1);
	const end = next === -1 ? changelog.length : next + 1;
	const unreleased = changelog.slice(start, end).trim();
	const body = [...entries, unreleased].filter(Boolean).join("\n\n");
	const rest = changelog.slice(end);
	return `${changelog.slice(0, start)}\n## [${version}] - ${date}\n\n${body}\n${rest && `\n${rest}`}`;
}

export function runFoldChangelog({
	repoRoot,
	version,
	date,
	dryRun,
}: FoldOptions): FoldResult {
	const fail = (...lines: string[]) => ({
		ok: false,
		output: lines.join("\n"),
	});
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		return fail(`version must be X.Y.Z, got "${version}"`);
	}

	const dir = join(repoRoot, FRAGMENT_DIR);
	const names = existsSync(dir)
		? readdirSync(dir)
				.filter((name) => name !== "README.md" && !name.startsWith("."))
				.sort(compareNames)
		: [];
	if (names.length === 0) {
		return { ok: true, output: "No changelog fragments to fold." };
	}

	const fragments = names.map((name) => ({
		name,
		content: readFileSync(join(dir, name), "utf-8").replaceAll("\r\n", "\n"),
	}));
	const problems = fragments.flatMap(({ name, content }) => {
		const problem = fragmentProblem(name, content);
		return problem ? [`${FRAGMENT_DIR}/${name}: ${problem}`] : [];
	});
	if (problems.length > 0) return fail(...problems);

	const path = join(repoRoot, "CHANGELOG.md");
	const changelog = readFileSync(path, "utf-8");
	if (!changelog.includes(`${UNRELEASED}\n`)) {
		return fail(`CHANGELOG.md has no "${UNRELEASED}" heading`);
	}
	if (changelog.includes(`\n## [${version}]`)) {
		return fail(`CHANGELOG.md already has a ${version} section`);
	}

	const folded = cutVersion(
		changelog,
		fragments.map(({ content }) => content.trim()),
		version,
		date,
	);
	if (dryRun) return { ok: true, output: folded };

	writeFileSync(path, folded);
	for (const name of names) rmSync(join(dir, name));
	return {
		ok: true,
		output: `Folded ${names.length} fragment(s) into CHANGELOG.md under ${version}: ${names.join(", ")}`,
	};
}

if (isEntryPoint(import.meta.url)) {
	const args = process.argv.slice(2);
	const result = runFoldChangelog({
		repoRoot: resolveRepoRoot(),
		version: args.find((arg) => !arg.startsWith("--")) ?? "",
		// en-CA formats as YYYY-MM-DD in local time.
		date: new Date().toLocaleDateString("en-CA"),
		dryRun: args.includes("--dry-run"),
	});
	(result.ok ? process.stdout : process.stderr).write(
		`${result.output.trimEnd()}\n`,
	);
	process.exitCode = result.ok ? 0 : 1;
}
