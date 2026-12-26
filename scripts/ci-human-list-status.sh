#!/bin/bash
# Puts the human-list guard's outcome on the PR's head commit as the status
# "Must-approve list", which pr-readiness.ts reads: pending while the PR waits
# for Alex. Exits non-zero, failing the job, unless the status was set.
# Usage: scripts/ci-human-list-status.sh <waiting|passed>
# Needs GH_TOKEN, GITHUB_REPOSITORY and HEAD_SHA.
set -euo pipefail

case "${1:-}" in
  waiting)
    state=pending
    description="Waiting for Alex: add the alex-approved label"
    ;;
  passed)
    state=success
    description="Nothing waits for approval"
    ;;
  *)
    echo "The guard gave no outcome, so it is broken: see its step's output." >&2
    exit 1
    ;;
esac

gh api "repos/${GITHUB_REPOSITORY:?}/statuses/${HEAD_SHA:?}" \
  -f state="$state" -f context="Must-approve list" -f description="$description"
