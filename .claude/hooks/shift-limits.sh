#!/bin/bash
# PreToolUse and subagent hook: enforces a night shift's time, budget and lane
# limits (Docs/AUTOPILOT_MANDATE.md § 3). Exit 2 blocks the call. The rules,
# and what they can't see, are in packages/core/src/usage-capture/shift-limits.ts.
#
# With no shift file this exits before starting node.
set -uo pipefail

dir=${CLAUDE_PROJECT_DIR:-$(cd "${0%/*}/../.." && pwd)}
# A worktree under the primary checkout falls back to its shift file.
root=${dir%%/tmp/worktrees/*}
root=${root%%/.claude/worktrees/*}
# Left by a running shift, so it is still enforced if its file disappears.
active="${HOME:-}/.claude/questlog-shift/active"
if [ ! -e "$dir/tmp/shift.json" ] && [ ! -e "$root/tmp/shift.json" ] &&
	[ ! -e "$active/${dir//\//-}" ] && [ ! -e "$active/${root//\//-}" ]; then
	cat >/dev/null
	exit 0
fi

INPUT=$(cat)
code=$(cd "${0%/*}/../.." && pwd)
loader="$code/packages/core/node_modules/tsx/dist/loader.mjs"
[ -f "$loader" ] || loader="$root/packages/core/node_modules/tsx/dist/loader.mjs"

printf '%s' "$INPUT" | CLAUDE_PROJECT_DIR="$dir" node --import "$loader" \
	"$code/packages/core/src/usage-capture/shift-limits.ts"
status=$?
[ $status -eq 0 ] && exit 0
[ $status -eq 2 ] && exit 2

# The check itself failed. Deny what would spend or change code; leave the rest
# usable so it can be fixed.
if printf '%s' "$INPUT" | grep -qE '"hook_event_name": *"PreToolUse"' &&
	printf '%s' "$INPUT" | grep -qE '"tool_name": *"(Agent|Task|SendMessage|Edit|Write|NotebookEdit)"'; then
	echo "Shift limit: the check could not run, so no agent launches or edits. Run pnpm install in $root, or delete tmp/shift.json if no shift is running." >&2
	exit 2
fi
exit 0
