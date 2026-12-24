#!/bin/bash
# After a merge into develop, waits for dev to run that commit and for its smoke
# test. Logic: packages/ci/src/watch-dev.ts. Can take 20 minutes.
# Usage: scripts/watch-dev.sh <full merge commit sha>
# Exit: 0 healthy, 1 failed (prints revert steps), 2 error, 4 unknown.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
exec "$root/packages/ci/node_modules/.bin/tsx" "$root/packages/ci/src/watch-dev.ts" "$@"
