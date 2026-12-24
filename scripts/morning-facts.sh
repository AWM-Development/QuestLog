#!/bin/bash
# The morning report's facts as one line of JSON (Docs/tickets/MORNING_REPORT.md).
# Reads git and GitHub; changes no file.
#   morning-facts.sh [--hours <n>]
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

bash scripts/fetch-shift-refs.sh ||
	echo "morning-facts: git fetch failed, so this may be out of date" >&2
exec packages/ci/node_modules/.bin/tsx packages/ci/src/morning-facts.ts "$@"
