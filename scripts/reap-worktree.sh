#!/bin/bash
# Tears down a worktree's per-worktree Postgres stack, if any, then removes
# the git worktree itself, then, in a cloud session, drops its databases.
# Uncommitted changes block removal (all steps) unless --force is passed — see
# Docs/IMPLEMENTATION_NOTES.md § T-087. Safe to run twice on an already-reaped
# name: a rerun drops whatever databases a failed run left, and removes the
# stack of a worktree git has already forgotten, if it was started there. A
# locked or broken worktree is refused even with --force, and a stack that
# another worktree also uses is kept.
set -uo pipefail

WORKTREE_NAME="${1:-}"
FORCE=false
if [ "${2:-}" = "--force" ]; then
  FORCE=true
fi

if ! [[ "$WORKTREE_NAME" =~ ^[A-Za-z0-9._-]+$ ]] || [ "$WORKTREE_NAME" = "." ] || [ "$WORKTREE_NAME" = ".." ]; then
  echo "Usage: $0 <worktree-name> [--force] — a plain directory name, not a path" >&2
  exit 1
fi

# libpq lets these override or redirect -h localhost.
unset PGHOSTADDR PGHOST PGSERVICE PGSERVICEFILE

source "$(dirname "${BASH_SOURCE[0]}")/test-db-names.sh"

# Every registered worktree's path, the primary checkout first.
listing="$(git worktree list --porcelain)" || exit 1
worktrees="$(sed -n 's/^worktree //p' <<< "$listing")"
primary="${worktrees%%$'\n'*}"
[ -n "$primary" ] || { echo "reap-worktree: not in a git checkout" >&2; exit 1; }

# The registered worktree of this name, and the paths where one is gone.
path=""
gone=()
stray=""
for layout in tmp/worktrees .claude/worktrees; do
  candidate="$primary/$layout/$WORKTREE_NAME"
  if grep -qxF -- "$candidate" <<< "$worktrees"; then
    path="${path:-$candidate}"
  elif [ -e "$candidate" ]; then
    stray="$candidate"
  else
    gone+=("$candidate")
  fi
done

# A case-insensitive disk also finds a worktree registered as `t-1` under `T-1`;
# that one is no stray when the name asked for is registered elsewhere.
if [ -n "$stray" ] && ! { [ -n "$path" ] && grep -qixF -- "$stray" <<< "$worktrees"; }; then
  echo "reap-worktree: '$stray' is not a registered worktree — refusing" >&2
  exit 1
fi

port="${QUESTLOG_PG_PORT:-5433}"
psql_cmd=(psql -h localhost -p "$port" -U questlog -d "$TEST_DB_NAME_DEV")

# Listed once, before anything is removed, so a failed lookup changes nothing.
# Only a cloud session has databases to drop.
databases=""
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] &&
  ! databases="$(PGPASSWORD=questlog "${psql_cmd[@]}" -tAc "SELECT datname FROM pg_database")"; then
  if [ -n "$path" ]; then lanes=("$path"); else lanes=("${gone[@]}"); fi
  expected=()
  for lane in "${lanes[@]}"; do
    suffix="$(lane_suffix "$lane")" || exit 1
    for dbname in "${TEST_DB_NAMES_CI[@]}" questlog_test_web; do
      expected+=("$dbname$suffix")
    done
  done
  echo "reap-worktree: could not list databases, nothing removed; rerun to drop any of: ${expected[*]}" >&2
  exit 1
fi

# Drops the cloud databases of the worktree at $1, and no others; does nothing
# locally. Sets `found` to how many there were. Fails naming what is left.
drop_lane_databases() {
  local suffix dbname left=()
  found=0
  suffix="$(lane_suffix "$1")" || return 1
  [[ "$suffix" =~ ^_lane_[0-9a-f]{8}$ ]] || return 0
  while IFS= read -r dbname; do
    [[ "$dbname" =~ ^questlog_test[a-z_]*${suffix}$ ]] || continue
    found=$((found + 1))
    echo "reap-worktree: dropping database '$dbname'"
    PGPASSWORD=questlog "${psql_cmd[@]}" -c "DROP DATABASE IF EXISTS \"$dbname\" WITH (FORCE)" || left+=("$dbname")
  done <<< "$databases"
  if [ "${#left[@]}" -gt 0 ]; then
    echo "reap-worktree: left behind, rerun to drop: ${left[*]}" >&2
    return 1
  fi
}

compose_project_name() {
  printf 'questlog-%s' "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
}

compose_project="$(compose_project_name "$WORKTREE_NAME")"

# For a worktree git has forgotten only the name is left, and every checkout on
# this Docker daemon shares project names. Succeeds if the project has
# containers and each was started in one of the missing folders.
forgotten_stack() {
  local listed line folder
  command -v docker >/dev/null || return 1
  # One line per container, running or stopped, even with the label missing.
  if ! listed="$(docker ps -a --filter "label=com.docker.compose.project=$compose_project" \
    --format 'dir={{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null)"; then
    # A cloud session starts no stacks, and may have docker with no daemon.
    [ "${CLAUDE_CODE_REMOTE:-}" != "true" ] || return 1
    echo "reap-worktree: couldn't check Postgres stack '$compose_project', listing its containers failed" >&2
    exit 1
  fi
  [ -n "$listed" ] || return 1
  while IFS= read -r line; do
    folder="${line#dir=}"
    if [ -z "$folder" ]; then
      echo "reap-worktree: keeping Postgres stack '$compose_project', its folder label is missing, so it may be another checkout's"
      return 1
    fi
    if ! printf '%s\n' "${gone[@]+"${gone[@]}"}" | grep -qxF -- "$folder"; then
      echo "reap-worktree: keeping Postgres stack '$compose_project', it was started from '$folder'"
      return 1
    fi
  done <<< "$listed"
}

# Removes this name's stack, if there is one and no registered worktree but the
# primary and $1 uses it; with no $1, only if it is a forgotten_stack. Sets
# `removed` if it did; fails if the removal did.
teardown_stack() {
  local other
  removed=""
  while IFS= read -r other; do
    if [ "$other" != "$primary" ] && [ "$other" != "$1" ] &&
      [ "$(compose_project_name "$(basename "$other")")" = "$compose_project" ]; then
      echo "reap-worktree: keeping Postgres stack '$compose_project', '$other' uses it too"
      return 0
    fi
  done <<< "$worktrees"
  if [ -z "$1" ]; then
    forgotten_stack || return 0
  else
    [ -n "$(docker compose -p "$compose_project" ps -aq 2>/dev/null)" ] || return 0
  fi
  echo "reap-worktree: tearing down Postgres stack '$compose_project'"
  docker compose -p "$compose_project" down -v || return 1
  removed="$compose_project"
}

# Finish an earlier reap first, and stop there: a live worktree of the same name
# under the other layout is not what that rerun was for.
finished=0
for candidate in "${gone[@]+"${gone[@]}"}"; do
  drop_lane_databases "$candidate" || exit 1
  finished=$((finished + found))
done
if [ -z "$path" ] || [ "$finished" -gt 0 ]; then
  # `git worktree prune` forgets a hand-removed worktree but leaves its stack.
  if ! teardown_stack ""; then
    echo "reap-worktree: left behind, rerun to remove: Postgres stack '$compose_project'" >&2
    exit 1
  fi
  echo "reap-worktree: '$WORKTREE_NAME' already reaped, dropped $finished leftover database(s)${removed:+, removed Postgres stack '$removed'}"
  [ -z "$path" ] || echo "reap-worktree: run again to reap '$path'"
  exit 0
fi

refuse() {
  echo "reap-worktree: '$path' $1, nothing removed" >&2
  exit 1
}

# `git worktree remove` would refuse what follows, so these must run before the
# teardown takes the database with it.
locked="$(entry="worktree $path" awk '$0 == ENVIRON["entry"] { found = 1; next }
  found && /^$/ { exit }
  found && /^locked/ { print; exit }' <<< "$listing")"
[ -z "$locked" ] || refuse "is ${locked/locked /locked: }"

# A folder that is gone is not broken: git can still remove its registration.
if [ -e "$path" ]; then
  # `.git` must be a file naming an admin directory that names it back. Without
  # one, git run in the folder answers for the primary checkout.
  admin="$(git -C "$path" rev-parse --absolute-git-dir 2>/dev/null)"
  back="$(cat "$admin/gitdir" 2>/dev/null)"
  # With `worktree.useRelativePaths` it is relative to the admin directory.
  [[ "$back" = /* ]] || back="$admin/$back"
  { [ -f "$path/.git" ] && [ "$back" -ef "$path/.git" ]; } ||
    refuse "has a broken .git file"

  if [ "$FORCE" != true ]; then
    changes="$(git -C "$path" status --porcelain)" || refuse "cannot be checked for uncommitted changes"
    if [ -n "$changes" ]; then
      echo "reap-worktree: '$path' has uncommitted changes — refusing (pass --force to override)" >&2
      exit 1
    fi
  fi
fi

teardown_stack "$path"

if [ "$FORCE" = true ]; then
  git worktree remove "$path" --force || exit 1
else
  git worktree remove "$path" || exit 1
fi
echo "reap-worktree: removed '$path'"

drop_lane_databases "$path"
