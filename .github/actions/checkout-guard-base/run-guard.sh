#!/bin/bash
# Runs one guard from the base branch's copy against the PR checked out in the
# workspace. A guard the base branch doesn't have yet has nothing to protect,
# so the PR's own copy runs it.
# Usage: .github/actions/checkout-guard-base/run-guard.sh <guard>
set -euo pipefail

name="$1"
target="${GITHUB_WORKSPACE:?}"
code="${GUARD_BASE_DIR:?the base copy was not set up}"

if ! { [ -f "$code/scripts/ci-run.sh" ] && bash "$code/scripts/ci-run.sh" --has "$name"; }; then
  echo "::warning::The base branch has no $name guard yet; running the PR's own copy."
  code="$target"
  [ -d "$code/node_modules" ] ||
    (cd "$code" && pnpm install --frozen-lockfile --filter "@questlog/ci...")
fi

GUARD_REPO_ROOT="$target" exec "$code/scripts/ci-run.sh" "$name"
