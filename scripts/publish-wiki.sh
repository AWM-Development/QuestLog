#!/bin/bash
# Makes the GitHub wiki match Docs/wiki/, deletions included. One way only.
# Publishes the folder's *.md files and nothing else, committed or not.
# Usage: scripts/publish-wiki.sh [--dry-run] <wiki-git-url>
set -euo pipefail

usage() {
  echo "Usage: scripts/publish-wiki.sh [--dry-run] <wiki-git-url>" >&2
  exit 2
}
dry_run=false
if [ "${1:-}" = "--dry-run" ]; then
  dry_run=true
  shift
fi
# A flag in the wrong place must never turn a dry run into a real one.
[ $# -eq 1 ] || usage
url="$1"
[[ -n "$url" && "$url" != -* ]] || usage

repo="$(cd "$(dirname "$0")/.." && pwd)"
pages="$repo/Docs/wiki"
# Publishing an empty or wrong folder would delete every page on the wiki.
if [ ! -f "$pages/Home.md" ]; then
  echo "Refusing to publish: there is no Docs/wiki/Home.md in $repo." >&2
  exit 1
fi
source_commit="$(git -C "$repo" rev-parse HEAD)"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
wiki="$tmp/wiki"

# The URL may carry a credential, so git's messages are shown without it.
quietly() {
  local status=0 output
  output="$("$@" 2>&1)" || status=$?
  if [ "$status" -ne 0 ]; then
    printf '%s\n' "${output//"$url"/<wiki>}" |
      sed -E "s#[A-Za-z][A-Za-z0-9+.-]*://[^[:space:]'\"]*#<wiki>#g" >&2
  fi
  return "$status"
}

no_first_page() {
  echo "If the wiki has no page yet, Alex must create the first page on GitHub: it can't be cloned before that." >&2
  exit 1
}

if ! quietly git clone -q -- "$url" "$wiki"; then
  echo "Couldn't clone the wiki." >&2
  no_first_page
fi
if ! git -C "$wiki" rev-parse -q --verify HEAD >/dev/null; then
  echo "The wiki is empty." >&2
  no_first_page
fi

git -C "$wiki" rm -rq --ignore-unmatch .
# Checked here, not left to set -e: a commit without the pages deletes them all.
# -f: an ignore rule on this machine must not drop a page.
if ! { cp "$pages"/*.md "$wiki/" &&
  git -C "$wiki" add -A -f &&
  git -C "$wiki" cat-file -e :Home.md; }; then
  echo "Copying Docs/wiki/ into the wiki failed; nothing was published." >&2
  exit 1
fi

if git -C "$wiki" diff --cached --quiet; then
  echo "The wiki already matches Docs/wiki/."
  exit 0
fi
git -C "$wiki" diff --cached --name-status --no-renames

if [ "$dry_run" = true ]; then
  echo "Dry run: nothing was pushed."
  exit 0
fi

git -C "$wiki" \
  -c user.name="github-actions[bot]" \
  -c user.email="github-actions[bot]@users.noreply.github.com" \
  -c commit.gpgsign=false \
  commit -qm "Publish Docs/wiki from $source_commit"
if ! quietly git -C "$wiki" push -q origin HEAD; then
  echo "The push to the wiki was refused." >&2
  exit 1
fi
echo "Published Docs/wiki from $source_commit."
