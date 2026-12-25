#!/bin/bash
# Fails on unused files, exports or dependencies that knip-baseline.json doesn't
# list, and on listed ones that are gone. Real logic lives in
# packages/ci/src/dead-code-guard.ts.
# Usage: scripts/ci-dead-code-guard.sh [--update]
#   --update: remove baseline entries that no longer occur.
set -uo pipefail

pnpm --filter @questlog/ci run dead-code-guard "$@"
