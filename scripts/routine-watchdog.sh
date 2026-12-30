#!/bin/bash
# Checks that the night shift, the morning email and the Sunday audit ran, and
# opens, updates or closes an issue on GitHub. Logic:
# packages/ci/src/routine-watchdog.ts. Run by the Routine watchdog workflow.
# Exit: 0 all ran, 1 something is missing, 2 the issue can't be closed.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"
exec packages/ci/node_modules/.bin/tsx packages/ci/src/routine-watchdog.ts
