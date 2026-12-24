#!/bin/bash
# PreToolUse hook: denies tool calls that would add or create the
# `alex-approved` label (Docs/AUTOPILOT_MANDATE.md § 6). Only Alex adds it, and
# agents share Alex's GitHub identity. Exit 2 blocks the call.
#
# Limits: this stops the ordinary ways of adding the label, not a determined
# one. It reads the text of one tool call, so it cannot see a label name built
# at run time or encoded, a request body or script kept in a file, another
# language's HTTP client, or the label being clicked in a browser.
set -uo pipefail

INPUT=$(cat)

# Fast path: every denied form mentions "label" or the label name.
printf '%s' "$INPUT" | tr -d "\\\\\"'" | grep -qiE 'label|alex-approved' || exit 0

deny() {
	echo "Denied: only Alex adds or creates the alex-approved label (.claude/hooks/deny-approval-label.sh)." >&2
	exit 2
}

# Without node the call can't be inspected: deny anything naming the label.
if ! command -v node >/dev/null 2>&1; then
	printf '%s' "$INPUT" | grep -qi 'alex-approved' && deny
	exit 0
fi

# read, not $(cat <<...): bash 3.2 misparses quotes in a substituted heredoc.
IFS= read -r -d '' CHECK <<'JS'
const raw = require("fs").readFileSync(0, "utf8");
const NAME = "alex-approved";
const LABEL_MUTATION = /addlabelstolabelable|createlabel|updatelabel/;

// Commit messages, PR text and files being written may quote a denied command.
function withoutProse(command) {
	return command
		.replace(/(\bgit\b[^\n;&|<]*\bcommit\b[^\n;&|<]*(?:-F ?|--file[ =])-[ \t]*)<<-?[ \t]*(['"])(\w+)\2[ \t]*\n[\s\S]*?\n[ \t]*\3(?=\n|$)/g, "$1")
		.replace(/((?:^|\s)(?:-m|-b|-t|--message|--body|--title)(?:\s+|=))"\$\(\s*cat\s*<<-?[ \t]*(['"])(\w+)\2[ \t]*\n[\s\S]*?\n[ \t]*\3\s*\)"/g, "$1''")
		.replace(/\bcat\s*>>?\s*[^\s|;&<]+\s*<<-?[ \t]*(['"])(\w+)\1[ \t]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, "cat")
		.replace(/\bcat\s*<<-?[ \t]*(['"])(\w+)\1[ \t]*>>?[ \t]*[^\s|;&]+[ \t]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g, "cat")
		.replace(/((?:^|\s)(?:-m|-t|--message|--body|--title)(?:\s+|=))('[^']*'|"(?:\\.|[^"\\$`])*")/g, "$1''");
}

function deniedShell(command) {
	const c = withoutProse(command)
		.replace(/\\\r?\n/g, " ")
		.replace(/['"\\`]/g, "")
		.replace(/[ \t]+/g, " ")
		.toLowerCase();
	const named = c.includes(NAME);
	if (/\bgh\b[^;&|\n]* label [^;&|\n]*\bclone\b/.test(c)) return true;
	if (named && /\bgh\b[^;&|\n]* label [^;&|\n]*\b(create|edit)\b/.test(c)) return true;
	if (named && /\bgh\b[\s\S]*\b(pr|issue)\b[\s\S]*\b(edit|create|new)\b[\s\S]*(--add-label|--label| -l[ =a])/.test(c)) return true;

	if (!/\bgh\b[\s\S]*\bapi\b|\bcurl\b|\bwget\b/.test(c)) return false;
	if (LABEL_MUTATION.test(c) || (c.includes("mutation") && c.includes("labelids"))) return true;
	const writes = /(-x ?|--request[ =]|--method[ =])(post|put|patch)| -s{0,2}[dft](?![a-z-])| -[ft][a-z_]+(\[\])?=| -d[@{]|--(field|raw-field|input|data[a-z-]*|json|upload-file|post-data|post-file)\b/.test(c);
	if (!writes) return false;
	if (named && /\/labels\b|\blabels?(\[\d*\])* ?[:=[]/.test(c)) return true;
	// The body is in a file or stdin, so what it adds can't be checked.
	return /\/labels\b/.test(c) && /--input|[ =]@|--upload-file|--post-file/.test(c);
}

function hasLabelKeyNaming(value) {
	if (value === null || typeof value !== "object") return false;
	return Object.entries(value).some(
		([key, v]) =>
			(/label/i.test(key) && JSON.stringify(v).toLowerCase().includes(NAME)) ||
			hasLabelKeyNaming(v),
	);
}

function deniedTool(tool, input) {
	const verb = tool.split("__").pop();
	if (/^(get|list|search|read)(_|$)/.test(verb)) return false;
	const query = String(input.query ?? input.mutation ?? "").toLowerCase();
	if (LABEL_MUTATION.test(query)) return true;
	const text = JSON.stringify(input).toLowerCase();
	return (
		text.includes(NAME) &&
		(hasLabelKeyNaming(input) || verb.includes("label") || text.includes("/labels"))
	);
}

let denied;
try {
	const { tool_name: tool = "", tool_input: input = {} } = JSON.parse(raw);
	if (typeof input.command === "string") denied = deniedShell(input.command);
	else denied = tool.startsWith("mcp__") && deniedTool(tool, input);
} catch {
	denied = raw.toLowerCase().includes(NAME);
}
process.exit(denied ? 2 : 0);
JS

printf '%s' "$INPUT" | node -e "$CHECK"
[ $? -eq 0 ] || deny
