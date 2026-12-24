#!/bin/bash
# Fails a PR that changes a file outside the Files in scope of its ticket's
# `## Plan` on the base branch (without a plan, warns about files outside
# `Context files:`), touches `Docs/mockups/`, or targets a base branch other
# than `develop`. Real logic lives in
# packages/ci/src/scope-guard.ts (unit-tested there); this is the thin,
# runner-neutral entry point CI calls. Run from the repo root (or a worktree
# root) — never touches the working tree.
# Usage: scripts/ci-scope-guard.sh <base-ref> <head-branch> <base-branch-name>
#   base-ref:         diff base, e.g. origin/develop (default: origin/develop)
#   head-branch:      the PR's head branch name, e.g. feat/m-x/t-111-y
#   base-branch-name: the PR's base branch name, e.g. develop
set -uo pipefail

BASE_REF="${1:-origin/develop}"
HEAD_BRANCH="${2:-}"
BASE_BRANCH_NAME="${3:-develop}"

pnpm --filter @questlog/ci run scope-guard "$BASE_REF" "$HEAD_BRANCH" "$BASE_BRANCH_NAME"
