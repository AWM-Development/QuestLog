// Reads a ticket's `## Plan` → Files in scope (Docs/tickets/TICKET_SPEC.md).

const HEADER_RE = /^\*\*Files in scope:?\*\*/;
const ITEM_RE = /^\s*[-*]\s+(?:`([^`]+)`|(\S+))/;

/** The lines of the `## Plan` section, or null if there is none. Fenced examples don't count. */
function planLines(content: string): string[] | null {
	let fenced = false;
	let plan: string[] | null = null;
	for (const line of content.split("\n")) {
		if (/^\s*```/.test(line)) fenced = !fenced;
		else if (!fenced) {
			if (/^## Plan\s*$/.test(line)) plan = [];
			else if (plan && /^## /.test(line)) break;
			else plan?.push(line);
		}
	}
	return plan;
}

/**
 * The paths and globs a ticket's plan lists, without "(new)" markers or notes.
 * Null for a ticket with no Plan; empty for a Plan that lists nothing.
 */
export function parseFilesInScope(content: string): string[] | null {
	const lines = planLines(content);
	if (lines === null) return null;
	const header = lines.findIndex((line) => HEADER_RE.test(line));
	const paths: string[] = [];
	if (header === -1) return paths;
	for (const line of lines.slice(header + 1)) {
		if (line.trim() === "") continue;
		const item = line.match(ITEM_RE);
		if (!item) break;
		paths.push((item[1] ?? item[2]) as string);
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
