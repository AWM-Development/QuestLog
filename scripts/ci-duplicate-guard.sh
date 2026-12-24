#!/bin/bash
# Fails a PR that adds a duplicated block of code. Real logic lives in
# packages/ci/src/duplicate-guard.ts; this is the thin, runner-neutral entry
# point CI calls. Run from the repo root. Reads commits, not the working tree.
# Usage: scripts/ci-duplicate-guard.sh [base-ref]  (default: origin/develop)
set -uo pipefail

BASE_REF="${1:-origin/develop}"

pnpm --filter @questlog/ci run duplicate-guard "$BASE_REF"
