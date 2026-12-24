#!/bin/bash
# Fails on an import that crosses an app or package boundary. Real logic and
# the list of exceptions live in packages/ci/src/boundary-guard.ts. Run from the
# repo root. Reads HEAD, not the working tree.
# Usage: scripts/ci-boundary-guard.sh
set -uo pipefail

pnpm --filter @questlog/ci run boundary-guard
