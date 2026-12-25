#!/bin/bash
# Fails if any ticket file changed in this diff carries an unresolved
# `Gated on:` or an unmet `Blocked on:`. Real logic lives in
# packages/ci/src/gate-guard.ts (unit-tested there); this is the thin,
# runner-neutral entry point CI and T-115's pre-flight both call. Run from
# the repo root (or a worktree root) — never touches the working tree.
# Usage: scripts/ci-gate-guard.sh [base-ref] [head-branch]
#   base-ref:    default origin/develop
#   head-branch: names the PR's ticket; needed when the base branch reads
#                tickets from GitHub issues
set -uo pipefail

BASE_REF="${1:-origin/develop}"
HEAD_BRANCH="${2:-}"

pnpm --filter @questlog/ci run gate-guard "$BASE_REF" "$HEAD_BRANCH"
