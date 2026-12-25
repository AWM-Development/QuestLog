#!/bin/bash
# Moves tickets and gates onto GitHub issues. A dry run unless given --write.
#   import-tickets.sh [--repo owner/name [--write]]
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

exec packages/ci/node_modules/.bin/tsx packages/ci/src/import-tickets.ts "$@"
