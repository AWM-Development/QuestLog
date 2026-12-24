// Reads a ticket's `## Plan` → Files in scope (Docs/tickets/TICKET_SPEC.md).

const HEADER_RE = /^\*\*Files in scope:?\*\*:?(.*)$/;
// The other fields of TICKET_SPEC.md's plan: only these end the list.
const NEXT_FIELD_RE =
	/^\*\*(Goal|Steps|Reuse map|New abstractions allowed|Tests|Risk|Agent):?\*\*/;
const ITEM_RE = /^\s*[-*]\s+(?:`([^`]+)`|([^\s`]+))(.*)$/;
// What may follow a path: "(new)"-style markers, then a note after a dash.
const NOTE_RE = /^(\s*\([^()]*\))*(\s+[—–-]\s.*)?\s*$/;

/** The lines of the `## Plan` section, or null if there is none. Fenced examples don't count. */
function planLines(content: string): string[] | null {
	let fenced = false;
	let plan: string[] | null = null;
	for (const line of content.split("\n")) {
		if (/^\s*```/.test(line)) {
			fenced = !fenced;
			// Kept, so a fence inside a list is seen rather than skipped.
			plan?.push(line);
		} else if (!fenced) {
			if (/^## Plan\s*$/.test(line)) plan = [];
			else if (plan && /^## /.test(line)) break;
			else plan?.push(line);
		}
	}
	return plan;
}

const unreadable = (line: string) =>
	new Error(
		`Files in scope: can't read "${line.trim()}". Write one path or glob per bullet.`,
	);

/**
 * The paths and globs a ticket's plan lists, without "(new)" markers or notes.
 * Null for a ticket with no Plan; empty for a Plan that lists nothing. Throws on
 * a list it can't read in full.
 */
export function parseFilesInScope(content: string): string[] | null {
	const lines = planLines(content);
	if (lines === null) return null;
	const header = lines.findIndex((line) => HEADER_RE.test(line));
	if (header === -1) return [];
	const headerLine = lines[header] as string;
	if (!NOTE_RE.test(headerLine.match(HEADER_RE)?.[1] ?? "")) {
		throw unreadable(headerLine);
	}
	const paths: string[] = [];
	for (const line of lines.slice(header + 1)) {
		if (line.trim() === "") continue;
		if (NEXT_FIELD_RE.test(line)) break;
		const [, quoted, bare, rest] = line.match(ITEM_RE) ?? [];
		const path = quoted ?? bare;
		if (!path || /[:,;]$/.test(path) || !NOTE_RE.test(rest ?? "")) {
			throw unreadable(line);
		}
		paths.push(path);
	}
	return paths;
}

const GLOB_TOKENS: Record<string, string> = {
	"**/": "(?:.*/)?",
	"**": ".*",
	"*": "[^/]*",
	"?": "[^/]",
};

const escapeRegExp = (text: string) =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function globRegExp(glob: string): RegExp {
	const source = glob.replace(
		/\*\*\/|\*\*|\*|\?|\{([^{}]*)\}|[.+^$()|[\]{}\\]/g,
		(token, alternatives?: string) =>
			GLOB_TOKENS[token] ??
			(alternatives === undefined
				? `\\${token}`
				: `(?:${alternatives.split(",").map(escapeRegExp).join("|")})`),
	);
	// A directory covers everything under it.
	return new RegExp(`^${source}${glob.endsWith("/") ? "" : "$"}`);
}

/** Whether `path` is one of the entries, or matches one as a glob or directory. */
export function inScope(path: string, entries: string[]): boolean {
	return entries.some(
		(entry) => entry === path || globRegExp(entry).test(path),
	);
}
