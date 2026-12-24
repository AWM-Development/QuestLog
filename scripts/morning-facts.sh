#!/bin/bash
# The morning report's facts as one line of JSON (Docs/tickets/MORNING_REPORT.md).
# Reads git and GitHub; changes no file.
#   morning-facts.sh [--hours <n>]
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

fetched=""
bash scripts/fetch-shift-refs.sh || fetched="--fetch-failed"
# shellcheck disable=SC2086
exec packages/ci/node_modules/.bin/tsx packages/ci/src/morning-facts.ts $fetched "$@"
