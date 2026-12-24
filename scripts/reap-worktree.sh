#!/bin/bash
# Tears down a worktree's per-worktree Postgres stack, if any, then removes
# the git worktree itself, then, in a cloud session, drops its databases. Uncommitted changes block removal (both steps)
# unless --force is passed — see Docs/IMPLEMENTATION_NOTES.md § T-087. Safe
# to run twice on an already-reaped name. Run from the primary checkout.
set -uo pipefail

WORKTREE_NAME="${1:-}"
FORCE=false
if [ "${2:-}" = "--force" ]; then
  FORCE=true
fi

if [ -z "$WORKTREE_NAME" ]; then
  echo "Usage: $0 <worktree-name> [--force]" >&2
  exit 1
fi

WORKTREE_PATH="tmp/worktrees/$WORKTREE_NAME"

if [ ! -d "$WORKTREE_PATH" ]; then
  echo "reap-worktree: '$WORKTREE_PATH' not present — already reaped, nothing to do"
  exit 0
fi

if [ "$FORCE" != true ] && [ -n "$(git -C "$WORKTREE_PATH" status --porcelain 2>/dev/null)" ]; then
  echo "reap-worktree: '$WORKTREE_PATH' has uncommitted changes — refusing (pass --force to override)" >&2
  exit 1
fi

source "$(dirname "${BASH_SOURCE[0]}")/test-db-names.sh"

# Drops the cloud databases whose names end in this lane's suffix, and no
# others. $1 = the suffix (empty locally, where nothing is dropped).
drop_lane_databases() {
  local suffix="$1" port="${QUESTLOG_PG_PORT:-5433}" names dbname
  [[ "$suffix" =~ ^_lane_[0-9a-f]{8}$ ]] || return 0
  local -a psql_cmd=(psql -h localhost -p "$port" -U questlog -d "$TEST_DB_NAME_DEV")
  if ! names="$(PGPASSWORD=questlog "${psql_cmd[@]}" -tAc "SELECT datname FROM pg_database")"; then
    echo "reap-worktree: could not list databases; '*$suffix' left in place" >&2
    return 1
  fi
  while IFS= read -r dbname; do
    [[ "$dbname" =~ ^questlog_test[a-z_]*${suffix}$ ]] || continue
    echo "reap-worktree: dropping database '$dbname'"
    PGPASSWORD=questlog "${psql_cmd[@]}" -c "DROP DATABASE IF EXISTS \"$dbname\" WITH (FORCE)"
  done <<< "$names"
}

# Needs the full path: the worktree markers start with a slash.
suffix="$(lane_suffix "$PWD/$WORKTREE_PATH")" || exit 1

set +e

compose_project="questlog-$(printf '%s' "$WORKTREE_NAME" | tr '[:upper:]' '[:lower:]')"
if [ -n "$(docker compose -p "$compose_project" ps -q 2>/dev/null)" ]; then
  echo "reap-worktree: tearing down Postgres stack '$compose_project'"
  docker compose -p "$compose_project" down -v
fi

if [ "$FORCE" = true ]; then
  git worktree remove "$WORKTREE_PATH" --force
else
  git worktree remove "$WORKTREE_PATH"
fi && drop_lane_databases "$suffix"

echo "reap-worktree: removed '$WORKTREE_PATH'"
