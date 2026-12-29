#!/bin/bash
# Writes the night shift's record (Docs/tickets/EXECUTOR_ROUTINE.md § 6). The
# shift hook lets this run after the deadline, from the primary checkout only.
#   shift-record.sh [--stop <why>] [--security-finding <n>]... [--ask <id>]...
#   shift-record.sh --not-started <the SHIFT_NOT_STARTED line>
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

exec packages/ci/node_modules/.bin/tsx packages/ci/src/write-shift-record.ts "$@"
