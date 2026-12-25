#!/bin/bash
# The reviewer's only way to merge a PR into develop (REVIEW.md). Logic:
# packages/ci/src/merge-pr.ts, run from a clean checkout of origin/develop.
# Run develop's copy of this file too, not the checkout's:
#   git fetch origin develop &&
#   git show origin/develop:scripts/merge-pr.sh | bash -s -- <pr> <reviewed-sha>
# Exit: 0 merged, 1 refused, 2 error, 3 CI still pending.

# One function, so bash has read it all before anything can touch stdin.
main() {
  set -euo pipefail
  [ $# -eq 2 ] || {
    echo "Usage: merge-pr.sh <pr> <full reviewed commit sha>" >&2
    exit 2
  }
  repo="$(git rev-parse --show-toplevel)" || exit 2
  git -C "$repo" fetch -q origin +refs/heads/develop:refs/remotes/origin/develop </dev/null || exit 2

  # A real path: a guard started through a symlink such as /tmp can skip itself.
  # Each step checked: an empty path would make `cd` stay in the checkout, and
  # cleanup would delete it.
  local made
  made="$(mktemp -d "${TMPDIR:-/tmp}/questlog-merge.XXXXXXXX")" || exit 2
  [ -n "$made" ] && is_work_dir "$made" && [ -d "$made" ] && [ -z "$(ls -A "$made")" ] || {
    echo "No new temp directory: '$made'" >&2
    exit 2
  }
  work="$(cd "$made" && pwd -P)" || exit 2
  trap cleanup EXIT
  git -C "$repo" worktree add -q --detach "$work/develop" origin/develop </dev/null || exit 2
  cd "$work/develop"
  pnpm install --frozen-lockfile --prefer-offline --filter "@questlog/ci..." </dev/null >&2 || exit 2
  # Not through pnpm, which would replace the exit code.
  local code=0
  packages/ci/node_modules/.bin/tsx "$work/develop/packages/ci/src/merge-pr.ts" "$1" "$2" "$work" </dev/null || code=$?
  exit "$code"
}

is_work_dir() {
  case "$(basename "$1")" in
    questlog-merge.????????) return 0 ;;
    *) return 1 ;;
  esac
}

cleanup() {
  is_work_dir "$work" || return 0
  cd "$repo"
  git worktree remove --force "$work/target" 2>/dev/null || true
  git worktree remove --force "$work/develop" 2>/dev/null || true
  rm -rf "$work"
}

main "$@"
