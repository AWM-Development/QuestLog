#!/bin/bash
# How CI calls each guard. CI runs the base branch's copy of this file, so a
# guard's arguments come from the same commit as the guard itself. A new guard
# needs a name in GUARDS and a case below.
# Usage: scripts/ci-run.sh <guard>   reads BASE_BRANCH and HEAD_BRANCH
#        scripts/ci-run.sh --has <guard>
set -euo pipefail

GUARDS="gate scope report red-check human-list duplicate boundary"

if [ "${1:-}" = "--has" ]; then
  [[ " $GUARDS " == *" ${2:-} "* ]]
  exit
fi

# The guard code beside this file runs, wherever the caller is.
cd "$(dirname "$0")/.."

case "${1:-}" in
  # A workflow that predates the gate guard's HEAD_BRANCH sets none.
  gate) exec scripts/ci-gate-guard.sh "origin/$BASE_BRANCH" "${HEAD_BRANCH:-}" ;;
  scope) exec scripts/ci-scope-guard.sh "origin/$BASE_BRANCH" "$HEAD_BRANCH" "$BASE_BRANCH" ;;
  report) exec scripts/ci-report-guard.sh "origin/$BASE_BRANCH" "$HEAD_BRANCH" ;;
  red-check) exec scripts/ci-red-check-guard.sh "origin/$BASE_BRANCH" "$HEAD_BRANCH" ;;
  human-list) exec scripts/ci-human-list-guard.sh "origin/$BASE_BRANCH" "$BASE_BRANCH" ;;
  duplicate)
    # A release PR carries everything since the last one, duplication already
    # accepted on develop included.
    if [ "$BASE_BRANCH" != develop ]; then
      echo "Duplicate guard skipped: it only judges PRs into develop."
      exit 0
    fi
    exec scripts/ci-duplicate-guard.sh "origin/$BASE_BRANCH"
    ;;
  boundary) exec scripts/ci-boundary-guard.sh ;;
  *)
    echo "unknown guard: ${1:-}" >&2
    exit 1
    ;;
esac
