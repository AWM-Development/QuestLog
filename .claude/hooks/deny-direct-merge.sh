#!/bin/bash
# PreToolUse hook: agents merge a PR, or push to develop or main, only through
# scripts/merge-pr.sh (REVIEW.md). Exit 2 blocks the call. The check is in
# lib/direct-merge.cjs.
#
# Alex's own terminal is not affected: hooks see only Claude's tool calls. To
# let an interactive session merge on his say-so, he starts it with
# QUESTLOG_ALLOW_MERGE=1. It is read from the hook's environment, so setting it
# inside a command does nothing.
#
# Limits: this stops the ordinary ways of merging, not a determined one. It
# reads the text of one tool call, so it cannot see a command, URL or branch
# built at run time or encoded, a request body or script kept in a file, gh or
# git aliases, a repo's configured push refspecs, another language's HTTP
# client, or a button clicked in a browser.
set -uo pipefail

[ "${QUESTLOG_ALLOW_MERGE:-}" = 1 ] && exit 0

INPUT=$(cat)

# Fast path: every denied form mentions one of these.
printf '%s' "$INPUT" | tr -d "\\\\\"'" | grep -qiE 'push|merge|git/refs|updateref|deleteref|/contents|commitonbranch|_file' || exit 0

deny() {
	echo "Denied: merge only with scripts/merge-pr.sh <pr> <reviewed-sha> (REVIEW.md), and push only your own branch. If the PR is on the must-approve list, it is Alex's to merge. (.claude/hooks/deny-direct-merge.sh)" >&2
	exit 2
}

# Without node the call can't be inspected: deny the plain forms.
if ! command -v node >/dev/null 2>&1; then
	printf '%s' "$INPUT" | grep -qiE 'gh pr merge|merge_?pull_?request|auto_?merge|git push[^"]*(main|develop)' && deny
	exit 0
fi

printf '%s' "$INPUT" | node "$(dirname "$0")/lib/direct-merge.cjs"
[ $? -eq 0 ] || deny
