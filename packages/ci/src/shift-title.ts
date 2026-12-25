// The titles of a shift's PRs and commits, so none of them shows a raw shift id.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type TitleKind = "plans" | "report";

/** Alex's zone: a shift is named for the day he saw it start. */
const ZONE = "America/Denver";
const TICKET_PATH_RE =
	/^Docs\/tickets\/(?!reports\/)(?:.*\/)?(T-\d+)[^/]*\.md$/;
const PLAN_RE = /^## Plan\b/m;

const ticketIdOf = (path: string) => path.match(TICKET_PATH_RE)?.[1];

/** The ticket files of a checkout, repo-relative path and ticket id. */
export function ticketFiles(dir: string): { id: string; path: string }[] {
	const tickets = join(dir, "Docs/tickets");
	if (!existsSync(tickets)) return [];
	return (readdirSync(tickets, { recursive: true }) as string[]).flatMap(
		(name) => {
			const path = `Docs/tickets/${name}`;
			const id = ticketIdOf(path);
			return id ? [{ id, path }] : [];
		},
	);
}

/** The tickets this branch planned, or filed, that develop didn't have. */
function newIds(
	kind: TitleKind,
	dir: string,
	develop: Map<string, string>,
): string[] {
	const known = new Set<string>();
	for (const [path, content] of develop) {
		const id = ticketIdOf(path);
		if (id && (kind === "report" || PLAN_RE.test(content))) known.add(id);
	}
	return ticketFiles(dir)
		.filter(
			({ path }) =>
				kind === "report" ||
				PLAN_RE.test(readFileSync(join(dir, path), "utf-8")),
		)
		.map(({ id }) => id)
		.filter((id) => !known.has(id));
}

function inOrder(ids: string[]): string[] {
	const number = (id: string) => Number(id.slice(2));
	return [...new Set(ids)].sort((a, b) => number(a) - number(b));
}

const listed = (ids: string[]) =>
	ids.length < 2
		? ids.join("")
		: `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;

/** "T-238 to T-245" only where no number is missing. */
function span(ids: string[]): string {
	const [first = "", last = ""] = [ids[0], ids.at(-1)];
	const unbroken =
		Number(last.slice(2)) - Number(first.slice(2)) === ids.length - 1;
	return ids.length > 2 && unbroken ? `${first} to ${last}` : listed(ids);
}

export function shiftTitle(
	kind: TitleKind,
	startedAt: string,
	/** The shift's checkout, or null when there is none. */
	dir: string | null,
	develop: Map<string, string>,
	/** The report's new tickets, where they are issues and not files. */
	filedIssues?: string[],
): string {
	const day = new Intl.DateTimeFormat("en-US", {
		timeZone: ZONE,
		month: "short",
		day: "numeric",
	}).format(new Date(startedAt));
	const found =
		kind === "report" && filedIssues
			? filedIssues
			: dir === null
				? []
				: newIds(kind, dir, develop);
	const ids = inOrder(found);
	const rest =
		kind === "plans"
			? `plans${ids.length ? ` for ${listed(ids)}` : ""}`
			: `report${ids.length ? ` and new tickets (${span(ids)})` : ""}`;
	return `Night shift ${day}: ${rest}`;
}
