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
# client, or a button clicked in a browser. An `env` block in Claude's settings
# files could set QUESTLOG_ALLOW_MERGE.
set -uo pipefail

[ "${QUESTLOG_ALLOW_MERGE:-}" = 1 ] && exit 0

INPUT=$(cat)

# Fast path: every denied form mentions one of these.
printf '%s' "$INPUT" | tr -d "\\\\\"'" | grep -qiE 'push|merge|git/refs|updateref|deleteref|/contents|commitonbranch|_file|sync' || exit 0

deny() {
	echo "Denied: merge only with scripts/merge-pr.sh <pr> <reviewed-sha> (REVIEW.md), and push only your own branch. If the PR is on the must-approve list, it is Alex's to merge. (.claude/hooks/deny-direct-merge.sh)" >&2
	exit 2
}

printf '%s' "$INPUT" | node "$(dirname "$0")/lib/direct-merge.cjs"
case $? in
0) exit 0 ;;
10) deny ;;
esac

# The check didn't run: refuse only what is certainly a merge or such a push,
# written plainly at the start of a command.
start='(^|"command": ?"|&&|;|\|\|) *'
end='([ "\\;&|)]|$)'
word='[^ "\\;&|]'
plain="${start}gh pr merge${end}"
plain+="|${start}git push( +-${word}+)* +[^- \"\\;&|]${word}*( +-${word}+)* +(\+?HEAD:)?(refs/heads/)?(main|develop)${end}"
plain+='|"tool_name": ?"mcp__[^"]*(merge_pull_request|auto_merge|merge_branch)'
printf '%s' "$INPUT" | grep -qE "$plain" || exit 0
echo "The check could not run: install node, or fix .claude/hooks/lib/direct-merge.cjs (run it with the call's JSON on stdin to see the error)." >&2
deny
