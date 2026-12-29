// The machine part at the top of an audit report, written by /quality-audit
// (.claude/commands/quality-audit.md § 7) and read by the morning report.

import { isZonedTime } from "../../core/src/usage-capture/shift-file.js";

export interface AuditRecord {
	/** UTC, ending in Z. */
	finishedAt: string;
	start: string;
	end: string;
	/** Ids of the tickets the audit opened. */
	filed: string[];
	flaky: string[];
	/** Null when nothing was compared. */
	slower: string[] | null;
	/** Checks that didn't finish. */
	unfinished: string[];
}

const isStrings = (value: unknown) =>
	Array.isArray(value) && value.every((v) => typeof v === "string");

export function parseAuditRecord(content: string, name: string): AuditRecord {
	try {
		const json = content.match(
			/^<!-- quality-audit\r?\n([\s\S]*?)\r?\n-->/,
		)?.[1];
		if (json === undefined) throw new Error("no machine part at the top");
		const record = JSON.parse(json) as AuditRecord;
		const valid =
			isZonedTime(record.finishedAt) &&
			record.finishedAt.endsWith("Z") &&
			typeof record.start === "string" &&
			typeof record.end === "string" &&
			(record.slower === null || isStrings(record.slower)) &&
			[record.filed, record.flaky, record.unfinished].every(isStrings);
		if (!valid) throw new Error("a field is missing or has the wrong type");
		return record;
	} catch (error) {
		throw new Error(`bad audit report ${name}: ${(error as Error).message}`);
	}
}
