#!/bin/bash
# Reports what has piled up in the repo holding the current directory: ignored
# build folders, finished worktrees under tmp/worktrees/, and tracked generated
# files. --clean deletes the build folders only; it never removes a worktree or
# a tracked file.
# Usage: scripts/repo-audit.sh [--clean]
set -uo pipefail

CLEAN=false
if [ "$#" -eq 1 ] && [ "$1" = "--clean" ]; then
  CLEAN=true
elif [ "$#" -ne 0 ]; then
  echo "Usage: $0 [--clean]" >&2
  exit 1
fi

# Any of these would point git somewhere else, and an empty index would make
# tracked files look safe to delete.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
# An unreachable remote is reported, not waited on at a password prompt.
export GIT_TERMINAL_PROMPT=0
root="$(git rev-parse --show-toplevel)" || exit 1
cd "$root" || exit 1

number=0
summary=""

# finding <name> <tag> <detail line>...
finding() {
  local name="$1" tag="$2" line
  shift 2
  number=$((number + 1))
  printf '\n%s. `%s` (%s)\n' "$number" "$name" "$tag"
  for line in "$@"; do printf '   %s\n' "$line"; done
  summary="$summary| $number | \`$name\` | $tag |"$'\n'
}

# Whether the path or any folder above it, inside the repo, is a symlink.
through_symlink() {
  local path="$1"
  while [ "$path" != "." ]; do
    [ -L "$path" ] && return 0
    path="$(dirname "$path")"
  done
  return 1
}

# Whether a folder between this one and the repo root is its own checkout.
in_nested_checkout() {
  local path
  path="$(dirname "$1")"
  while [ "$path" != "." ]; do
    [ -e "$path/.git" ] && return 0
    path="$(dirname "$path")"
  done
  return 1
}

# Why --clean must leave the folder alone; prints nothing when it may delete it.
reason_to_keep() {
  local tracked untracked nested
  if through_symlink "$1"; then
    echo "it is reached through a symlink"
  elif in_nested_checkout "$1"; then
    echo "it is inside another git checkout"
  elif ! tracked="$(git --literal-pathspecs ls-files -- "$1")"; then
    echo "git could not list its tracked files"
  elif [ -n "$tracked" ]; then
    echo "it holds tracked files"
  elif ! git check-ignore -q -- "$1/"; then
    echo "git does not ignore it"
  elif ! untracked="$(git --literal-pathspecs ls-files --others --exclude-standard -- "$1")"; then
    echo "git could not list its untracked files"
  elif [ -n "$untracked" ]; then
    echo "it holds files git does not ignore"
  elif ! nested="$(find "$1" -name .git -print)" || [ -n "$nested" ]; then
    echo "it may hold another git checkout"
  fi
}

audit_build_folders() {
  local base name folder size reason found=false failed=false
  for base in . apps/* packages/*; do
    # A linked package is someone else's folder.
    through_symlink "$base" && continue
    for name in .turbo dist; do
      folder="${base#./}/$name"
      [ "$base" = "." ] && folder="$name"
      [ -d "$folder" ] || [ -L "$folder" ] || continue
      found=true
      size="$(du -sk "$folder" 2>/dev/null | cut -f1)"
      reason="$(reason_to_keep "$folder")"
      if [ -n "$reason" ]; then
        finding "$folder/" keep "${size:-?} KB. Not cleanable: $reason."
      elif [ "$CLEAN" != true ]; then
        finding "$folder/" remove "${size:-?} KB, ignored build output. --clean deletes it."
      elif rm -rf -- "$folder"; then
        finding "$folder/" remove "${size:-?} KB, deleted."
      else
        finding "$folder/" remove "${size:-?} KB, could not be deleted."
        failed=true
      fi
    done
  done
  [ "$found" = true ] || printf '\nNo `.turbo/` or `dist/` folders.\n'
  [ "$failed" = false ]
}

# Sets `state` (stale, in use, unknown) and `why` for the branch of a worktree.
judge_branch() {
  local branch="$1" tip own pulls remote pr_state merged sha base
  state=unknown
  if ! tip="$(git rev-parse --verify -q "refs/heads/$branch")" ||
    ! own="$(git rev-list --count "origin/develop..$tip" 2>/dev/null)"; then
    why="it could not be compared with origin/develop"
    return
  fi
  # See Docs/implementation-notes.d/T-126.md.
  if [ "$own" -eq 0 ]; then
    state="in use"
    why="no commits of its own yet"
    return
  fi
  if ! pulls="$(gh api "repos/{owner}/{repo}/pulls?state=all&per_page=100&head={owner}:$branch" \
    --jq '.[] | "\(.state) \(.merged_at != null) \(.head.sha) \(.base.ref)"' 2>/dev/null)"; then
    why="GitHub could not be reached"
    return
  fi
  if grep -q '^open ' <<< "$pulls"; then
    state="in use"
    why="it has an open PR"
    return
  fi
  while read -r pr_state merged sha base; do
    [ "$merged" = true ] && [ "$base" = develop ] || continue
    if [ "$sha" = "$tip" ] || git merge-base --is-ancestor "$tip" "$sha" 2>/dev/null; then
      state=stale
      why="its PR was merged into develop"
      return
    fi
  done <<< "$pulls"

  git ls-remote --exit-code --heads origin "refs/heads/$branch" >/dev/null 2>&1
  remote=$?
  if [ "$remote" -eq 0 ]; then
    state="in use"
    why="on the remote and not merged"
  elif [ "$remote" -ne 2 ]; then
    why="the remote could not be reached"
  elif [ -n "$pulls" ] ||
    git show-ref -q --verify "refs/remotes/origin/$branch" ||
    [ "$(git config "branch.$branch.merge")" = "refs/heads/$branch" ]; then
    state=stale
    why="gone from the remote"
  else
    state="in use"
    why="never pushed"
  fi
}

audit_worktrees() {
  local listing primary line path="" branch="" name found=false
  listing="$(git worktree list --porcelain)" || return 1
  primary="$(sed -n '1s/^worktree //p' <<< "$listing")"
  # Each record ends with a blank line, which $(...) strips from the last one.
  while IFS= read -r line; do
    case "$line" in
      "worktree "*) path="${line#worktree }" ;;
      "branch refs/heads/"*) branch="${line#branch refs/heads/}" ;;
      "")
        name="${path#"$primary/tmp/worktrees/"}"
        if [ "$name" != "$path" ]; then
          found=true
          # ssh, under ls-remote, would otherwise eat the rest of the listing.
          report_worktree "$name" "$path" "$branch" < /dev/null
        fi
        path=""
        branch=""
        ;;
    esac
  done <<< "$listing"$'\n'
  [ "$found" = true ] || printf '\nNo worktrees under `tmp/worktrees/`.\n'
}

report_worktree() {
  local name="$1" path="$2" branch="$3" state why changes size note=""
  if [ -z "$branch" ]; then
    state=unknown
    why="no branch is checked out"
  elif [ ! -d "$path" ]; then
    state=unknown
    why="its folder is missing"
  else
    judge_branch "$branch"
  fi
  size="$(du -sk "$path" 2>/dev/null | cut -f1)"
  size="${size:-?} KB on disk."
  if [ "$state" != stale ]; then
    finding "tmp/worktrees/$name" keep "$size" "Branch ${branch:-none}: $state, $why."
    return
  fi
  # --no-optional-locks: leave the index of a lane's worktree untouched.
  if ! changes="$(git --no-optional-locks -C "$path" status --porcelain 2>/dev/null)" || [ -n "$changes" ]; then
    note="It has uncommitted changes, so reaping will refuse."
  fi
  if [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]]; then
    finding "tmp/worktrees/$name" remove "$size" "Branch $branch: stale, $why." \
      "Run: bash scripts/reap-worktree.sh $name" ${note:+"$note"}
  else
    finding "tmp/worktrees/$name" remove "$size" "Branch $branch: stale, $why." \
      "reap-worktree.sh does not take this name; remove it by hand."
  fi
}

# Whether anything the pipeline runs calls the observability ingest.
ingestion_status() {
  local callers
  callers="$(git grep -lE '@questlog/observability (run )?ingest( |"|$)' -- \
    Docs/tickets/EXECUTOR_ROUTINE.md .claude/agents .claude/commands .claude/hooks \
    .claude/settings.json scripts ':!scripts/repo-audit.sh' | tr '\n' ' ')"
  if [ -n "$callers" ]; then
    echo "Live ingestion is called from: ${callers% }. This does not show that rows reach the store."
  else
    echo "Live ingestion is not wired in: nothing in the pipeline calls the observability ingest."
  fi
}

audit_tracked_files() {
  local reports=Docs/tickets/cost-reports files count=0 size=0 file bytes folders folder
  files="$(git ls-files -- "$reports/*.usage.json")" || return 1
  while IFS= read -r file; do
    [ -f "$file" ] || continue
    count=$((count + 1))
    bytes="$(wc -c < "$file")"
    size=$((size + bytes))
  done <<< "$files"
  finding "$reports/*.usage.json" keep-until-backfilled \
    "$count files, $(((size + 1023) / 1024)) KB." \
    "$(ingestion_status)" \
    "Older files have no backfill path into the store (T-053), so this may be their only copy."

  folders="$(git ls-files -- '*.json' ":!$reports/*.usage.json" |
    awk '{ if (!sub(/\/[^\/]*$/, "")) $0 = "."; n[$0]++ }
         END { for (d in n) if (n[d] > 50) print n[d] " " d }' | sort -rn)"
  [ -n "$folders" ] || return 0
  while read -r count folder; do
    finding "$folder/" tighten "$count tracked .json files. Check whether they are generated data."
  done <<< "$folders"
}

status=0
printf '# Repo audit\n\nRepo: %s\n' "$root"
printf '\n## Local artifacts\n'
audit_build_folders || status=1
audit_worktrees || status=1
printf '\n## Tracked files (report only)\n'
audit_tracked_files || status=1
printf '\n## Summary\n\n| # | Finding | Tag |\n|---|---|---|\n%s' "$summary"
exit "$status"
