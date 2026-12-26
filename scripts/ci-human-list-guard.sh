#!/bin/bash
# Fails a PR into develop that is on Alex's must-approve list
# (Docs/AUTOPILOT_MANDATE.md § 6) unless it carries the approval label. Real
# logic lives in packages/ci/src/human-list-guard.ts (unit-tested there); this
# is the thin, runner-neutral entry point CI calls. Run from the repo root.
# With the label present it also asks the GitHub API (via gh) which commit was
# approved, and needs GH_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, HEAD_SHA,
# HEAD_REF and HEAD_REPO. Exits 0 only when it passed. With GITHUB_OUTPUT set it
# appends outcome=passed or outcome=waiting; a broken run appends neither.
# Usage: PR_LABELS='["a","b"]' scripts/ci-human-list-guard.sh <base-ref> <base-branch-name>
set -uo pipefail

BASE_REF="${1:-origin/develop}"
BASE_BRANCH_NAME="${2:-develop}"

pnpm --filter @questlog/ci run human-list-guard "$BASE_REF" "$BASE_BRANCH_NAME"
