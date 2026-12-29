// How a shift ends: what only Alex can do, what is unfinished, and whether
// every open review finding has a ticket. `write-shift-record.ts` puts it in
// the record.

import {
	type Need,
	type ShiftRecord,
	needsSentence,
} from "../../core/src/usage-capture/shift-record.js";
import { type Readiness, findingGap, reviewNotes } from "./pr-readiness.js";
import { type PullDetails, isPrivateId, ticketOf } from "./pulls.js";

const SCOPE_CHECK = "Ticket Guards (Gate · Scope · Report)";

export type Judged = PullDetails & {
	state_: Readiness;
	/** The plans commit the reviewer checked this head against. */
	scopeSha: string | null;
	/** The job id of the check that reads the plan. */
	scopeJob: number | undefined;
};

export interface ShiftPulls {
	/** The plans PR, while it is open. */
	plans: Judged | undefined;
	/** The open PRs of the shift's tickets, drafts included. */
	tickets: Judged[];
}

const plansReady = ({ plans }: ShiftPulls) =>
	!plans || plans.state_.ready === true;

/** What may be merged, in order: nothing while the plans wait. */
export function mergeable(found: ShiftPulls): Judged[] {
	if (!plansReady(found)) return [];
	return [...(found.plans ? [found.plans] : []), ...found.tickets].filter(
		(pr) => pr.state_.ready,
	);
}

/** On a must-approve PR, his merge is the approval. */
const HELD_NOTE = "it waits for your alex-approved label";

const held = (pr: Judged) => pr.state_.ready && pr.state_.held;

/** "T-180: split the notes" as "split the notes (T-180)". */
function what({ title }: PullDetails): string {
	const [, id, rest] = title.match(/^([TS]-\d+): *(.*)$/) ?? [];
	return id ? `${rest} (${id})` : title;
}

function rerun(pr: Judged, plans: Judged | undefined): string {
	// A private ticket's plan isn't on the plans branch, so no check reads it.
	if (isPrivateId(ticketOf(pr) ?? "")) return "";
	const checked =
		pr.scopeSha !== null && (!plans || plans.sha.startsWith(pr.scopeSha));
	if (checked) return "";
	const command = pr.scopeJob ? `: \`gh run rerun --job ${pr.scopeJob}\`` : "";
	return `. After the plans, first re-run its \`${SCOPE_CHECK}\` check${command}.`;
}

function merge(pr: Judged, lead: string): Need {
	const how = held(pr) ? `merge (${HELD_NOTE})` : "merge";
	return { pr: pr.number, text: `${lead}: ${how}: ${pr.url}` };
}

function securityAsk(flagged: ShiftRecord["securityFinding"]): string[] {
	if (flagged === false || flagged === 0) return [];
	if (typeof flagged === "number") {
		const tickets = count(flagged, "security ticket");
		return [`Look at the ${tickets} the shift flagged, in the private repo.`];
	}
	return ["Ask about the security finding the shift flagged."];
}

export function needsOfAlex(
	found: ShiftPulls,
	{
		trial,
		asks,
		securityFinding,
	}: {
		trial: boolean;
		asks: string[];
		securityFinding: ShiftRecord["securityFinding"];
	},
): Need[] {
	const { plans } = found;
	const offered = mergeable(found);
	const merges = offered.flatMap((pr): Need[] => {
		if (!trial) return held(pr) ? [merge(pr, what(pr))] : [];
		if (pr.number === plans?.number) {
			const label = held(pr) ? ` (${HELD_NOTE})` : "";
			return [
				{
					pr: pr.number,
					text: `Merge the plans first${label}: ${pr.url}`,
				},
			];
		}
		const need = merge(pr, what(pr));
		return [{ ...need, text: `${need.text}${rerun(pr, plans)}` }];
	});
	const rest = [...asks, ...securityAsk(securityFinding)].map(
		(text): Need => ({ pr: null, text }),
	);
	const own: Need[] = trial
		? [{ pr: null, own: true, text: "Last, merge this report's own PR." }]
		: [];
	return [...merges, ...rest, ...own];
}

export function forAlexBlock(needs: Need[], trial: boolean): string {
	const order = trial && needs.length > 1 ? ", in this order" : "";
	const list = needs.map((need, i) => `${i + 1}. ${need.text}`).join("\n");
	return `## For Alex\n\n${needsSentence(needs.length)}${order}.\n${list && `\n${list}\n`}`;
}

/** The lines under Unfinished for the shift's open PRs. */
export function unfinishedLines(found: ShiftPulls, trial: boolean): string[] {
	const all = [...(found.plans ? [found.plans] : []), ...found.tickets];
	return all.flatMap((pr) => {
		if (!pr.state_.ready) {
			return [`- Not ready: ${pr.url} (${pr.state_.reason})`];
		}
		if (!plansReady(found)) return [`- Waiting on the plans: ${pr.url}`];
		if (trial || held(pr)) return [];
		return [
			`- Not merged yet: ${pr.url} (passed review: a reviewer merges it)`,
		];
	});
}

/** `--filed 376=T-238,T-243` or `--filed 376=none:"<why>"`, by PR. */
export function parseFiled(values: string[]): Record<string, string[]> {
	const filed: Record<string, string[]> = {};
	for (const value of values) {
		const [, pr, rest = ""] = value.match(/^(\d+)=([\s\S]+)$/) ?? [];
		const reason = rest.match(/^none:\s*(\S[\s\S]*)$/)?.[1];
		const entries = reason ? [`none: ${reason.trim()}`] : rest.split(",");
		if (!pr || !(reason || entries.every((id) => /^T-\d+$/.test(id)))) {
			throw new Error(
				`--filed ${value}: use <pr>=T-###[,T-###] or <pr>=none:"<reason>"`,
			);
		}
		filed[pr] = [...new Set([...(filed[pr] ?? []), ...entries])];
	}
	return filed;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * Why the shift can't close yet: findings with no ticket behind them. A null
 * `ticketIds` is a list that couldn't be read, which holds no ticket back.
 */
export function findingGaps(
	reviewed: {
		number: number;
		sha: string;
		comments: { author: string; body: string }[] | null;
	}[],
	me: string,
	filed: Record<string, string[]>,
	ticketIds: Set<string> | null,
	fromIssues: boolean,
): { gaps: string[]; unread: string[] } {
	const gaps: string[] = [];
	const unread: string[] = [];
	const missing = fromIssues
		? "and there is no such issue"
		: "which has no ticket file on the shift's branch";
	let unchecked = false;
	for (const { number, sha, comments } of reviewed) {
		if (comments === null) {
			unread.push(`PR #${number}'s review couldn't be read`);
			continue;
		}
		const notes = reviewNotes(me, sha, comments);
		const { unknown, short } = findingGap(
			notes,
			(id) => {
				unchecked ||= ticketIds === null;
				return ticketIds?.has(id) ?? true;
			},
			filed[number],
		);
		for (const id of unknown) {
			gaps.push(`PR #${number} is filed as ${id}, ${missing}`);
		}
		if (short) {
			const whose = short.startsWith("has no") ? "'s review" : "";
			gaps.push(`PR #${number}${whose} ${short}`);
		}
	}
	if (unchecked) {
		unread.unshift(
			"the issues couldn't be listed, so filed tickets weren't checked",
		);
	}
	return { gaps, unread };
}
