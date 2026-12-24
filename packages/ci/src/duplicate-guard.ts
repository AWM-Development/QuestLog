// Fails a PR that adds a duplicated block, naming both places. Existing
// duplication never fails. Same layout as scope-guard.ts.
import {
	gitAddedLines,
	gitMergeBase,
	isEntryPoint,
	readFilesAtRef,
	resolveRepoRoot,
} from "./guard-utils.js";

// Counted in significant lines. Tuned on merged PRs:
// Docs/implementation-notes.d/T-217.md.
const MIN_LINES = 9;
const MIN_TEST_LINES = 12;

const CODE_RE = /\.([cm]?[jt]sx?|sh|css)$/;
const SKIPPED_RE =
	/(^|\/)(migrations|__snapshots__|dist|generated)\/|\.snapshot\.|\.gen\.|\.d\.[cm]?ts$|^Docs\//;
const GENERATED_HEADER_RE = /^.{0,200}@generated/s;
const TEST_RE =
	/\.(test|spec|e2e)\.[cm]?[jt]sx?$|(^|\/)(e2e|__tests__|__fixtures__|test-fixtures)\/|(^|\/)test-(helpers|utils)\.tsx?$/;

const IMPORT_START_RE = /^(import\b(?!\s*[.(])|export\s+(type\s+)?[{*])/;
const IMPORT_END_RE = /from\s+["']|["'];?$|;$/;

interface Line {
	text: string;
	line: number;
}

/** The lines that count toward a block: no blanks, bare punctuation, comments or imports. */
export function significantLines(path: string, content: string): Line[] {
	const lines: Line[] = [];
	let inComment = false;
	let inImport = false;
	for (const [i, raw] of content.split("\n").entries()) {
		const text = raw.trim();
		if (inComment) {
			inComment = !text.includes("*/");
		} else if (text.startsWith("/*") || text.startsWith("{/*")) {
			inComment = !text.includes("*/");
		} else if (inImport) {
			inImport = !IMPORT_END_RE.test(text);
		} else if (IMPORT_START_RE.test(text)) {
			inImport = !IMPORT_END_RE.test(text);
		} else if (
			/\w/.test(text) &&
			!text.startsWith("//") &&
			!(path.endsWith(".sh") && text.startsWith("#"))
		) {
			lines.push({ text, line: i + 1 });
		}
	}
	return lines;
}

interface Place {
	path: string;
	start: number;
	end: number;
}

export interface Duplicate {
	/** Significant lines in the block. */
	lines: number;
	/** A copy at least half of whose lines the PR added. */
	added: Place;
	other: Place;
}

export interface DuplicateGuardDeps {
	headFiles: () => Map<string, string>;
	/** The same files as they were at the merge base. */
	baseFiles: () => Map<string, string>;
	/** Line numbers the PR added, by path. */
	addedLines: () => Map<string, Set<number>>;
}

export interface DuplicateGuardResult {
	ok: boolean;
	duplicates: Duplicate[];
	filesRead: number;
}

function isCheckedPath(path: string): boolean {
	return CODE_RE.test(path) && !SKIPPED_RE.test(path);
}

function significantFiles(files: Map<string, string>): Map<string, Line[]> {
	return new Map(
		[...files]
			.filter(([, content]) => !GENERATED_HEADER_RE.test(content))
			.map(([path, content]) => [path, significantLines(path, content)]),
	);
}

const joined = (lines: Line[]) => `\n${lines.map((l) => l.text).join("\n")}\n`;

function occurrences(texts: string[], block: string): number {
	let count = 0;
	for (const text of texts) {
		// Neighbouring copies share the newline between them.
		for (
			let at = text.indexOf(block);
			at >= 0;
			at = text.indexOf(block, at + block.length - 1)
		) {
			count++;
		}
	}
	return count;
}

const place = (path: string, block: Line[]): Place => ({
	path,
	start: (block[0] as Line).line,
	end: (block.at(-1) as Line).line,
});

const overlaps = (a: Place, b: Place) =>
	a.path === b.path && a.start <= b.end && b.start <= a.end;

export function runDuplicateGuard(
	deps: DuplicateGuardDeps,
): DuplicateGuardResult {
	const head = significantFiles(deps.headFiles());
	const added = deps.addedLines();

	const window = (lines: Line[], at: number) =>
		joined(lines.slice(at, at + MIN_LINES));
	const index = new Map<string, [string, number][]>();
	for (const [path, lines] of head) {
		for (let i = 0; i + MIN_LINES <= lines.length; i++) {
			const key = window(lines, i);
			const places = index.get(key);
			if (places) places.push([path, i]);
			else index.set(key, [[path, i]]);
		}
	}

	const headTexts = [...head.values()].map(joined);
	const baseTexts = [...significantFiles(deps.baseFiles()).values()].map(
		joined,
	);
	const found: Duplicate[] = [];

	for (const [path, addedHere] of added) {
		const lines = head.get(path);
		if (!lines) continue;
		for (let i = 0; i + MIN_LINES <= lines.length; i++) {
			for (const [otherPath, j] of index.get(window(lines, i)) ?? []) {
				if (path === otherPath && i === j) continue;
				const other = head.get(otherPath) as Line[];
				// Already covered by the match starting a line earlier.
				if (i > 0 && j > 0 && lines[i - 1]?.text === other[j - 1]?.text) {
					continue;
				}
				let length = MIN_LINES;
				while (
					i + length < lines.length &&
					lines[i + length]?.text === other[j + length]?.text
				) {
					length++;
				}
				if (path === otherPath) length = Math.min(length, Math.abs(i - j));
				const minimum =
					TEST_RE.test(path) && TEST_RE.test(otherPath)
						? MIN_TEST_LINES
						: MIN_LINES;
				if (length < minimum) continue;

				const block = lines.slice(i, i + length);
				const newLines = block.filter((l) => addedHere.has(l.line)).length;
				if (newLines * 2 < length) continue;
				// A moved or renamed copy leaves the count as it was.
				const text = joined(block);
				const count = occurrences(headTexts, text);
				if (count < 2 || count <= occurrences(baseTexts, text)) continue;

				found.push({
					lines: length,
					added: place(path, block),
					other: place(otherPath, other.slice(j, j + length)),
				});
			}
		}
	}

	// One finding per added region, the longest first.
	const duplicates: Duplicate[] = [];
	for (const next of found.sort((a, b) => b.lines - a.lines)) {
		const covered = duplicates.some(
			(d) => overlaps(d.added, next.added) || overlaps(d.other, next.added),
		);
		if (!covered) duplicates.push(next);
	}

	return {
		ok: head.size > 0 && duplicates.length === 0,
		duplicates,
		filesRead: head.size,
	};
}

export function duplicateDeps(
	repoRoot: string,
	baseRef: string,
): DuplicateGuardDeps {
	return {
		headFiles: () => readFilesAtRef(repoRoot, "HEAD", isCheckedPath),
		baseFiles: () =>
			readFilesAtRef(repoRoot, gitMergeBase(repoRoot, baseRef), isCheckedPath),
		addedLines: () => gitAddedLines(repoRoot, baseRef),
	};
}

function printResult(result: DuplicateGuardResult): void {
	const at = (p: Place) => `${p.path}:${p.start}-${p.end}`;
	for (const d of result.duplicates) {
		console.error(
			`❌ ${d.lines} duplicated lines: ${at(d.added)} repeats ${at(d.other)}`,
		);
	}
	if (result.filesRead === 0) {
		console.error("❌ Duplicate guard read no code files.");
	}
	if (result.ok) {
		console.log(
			`✅ Duplicate guard passed — no new duplicated blocks (${result.filesRead} files).`,
		);
	}
}

if (isEntryPoint(import.meta.url)) {
	const baseRef = process.argv[2] ?? "origin/develop";
	const result = runDuplicateGuard(duplicateDeps(resolveRepoRoot(), baseRef));
	printResult(result);
	process.exit(result.ok ? 0 : 1);
}
