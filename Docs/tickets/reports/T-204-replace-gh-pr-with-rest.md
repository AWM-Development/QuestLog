# T-204 — Replace `gh pr` with REST calls in the pipeline

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-204-replace-gh-pr-with-rest
**Diff:** 15 files
**Complexity tier:** S (from the ticket)
**Strategy-gate flag:** no (from the ticket)

## What shipped

The pipeline commands and the diff-stat sync use GitHub's REST API instead of `gh pr`. The shared calls are in `Docs/tickets/COMMANDS.md` § "GitHub calls". There were no `gh issue` calls. `board.service.ts`, the CI guards and the queued tickets already used `gh api`. The `gh pr` strings left in `packages/ci` and `packages/core` are inputs to hook tests. Workflows are unchanged.

## Test evidence

Red, new fixtures against the old code (`vitest run diff-stat` in `packages/observability`):

```
 Test Files  2 failed | 1 passed (3)
      Tests  10 failed | 8 passed (18)
```

Green, after rebasing on `develop` (`pnpm --filter @questlog/observability test`):

```
 ✓ src/diff-stat-sync-db.test.ts (8 tests) 90ms
 ✓ src/diff-stat-sync.test.ts (7 tests) 2ms
 Test Files  11 passed (11)
      Tests  55 passed (55)
```

`pnpm lint` and `pnpm typecheck`: 9 of 9 tasks. `pnpm build`: 4 of 4.

Each call run once against this repo, output trimmed. PRs for a branch, then PRs naming a ticket:

```
{"head":"feat/m-autopilot/t-225-cloud-setup-script","merged_at":"2026-12-24T17:36:22Z","number":355,"state":"closed","title":"T-225: cloud environment setup script, timed"}
{"head":"feat/m-autopilot/t-225-cloud-setup-script","merged_at":"2026-12-24T17:36:22Z","number":355,"state":"closed","title":"T-225: cloud environment setup script, timed"}
```

Open PRs into `develop`, then newest open and last-updated closed:

```
{"head":"tickets/m-autopilot-followups","number":360,"title":"File follow-up tickets T-228 to T-232"}
{"head":"feat/m-autopilot/t-218-review-and-merge-loop","number":359,"title":"T-218: REVIEW.md, reviewer merge step and fix loop"}
{"head":"chore/role-skills","number":358,"title":"chore: add investigate, orchestrate and implement role skills"}
{"head":"tickets/m-autopilot-followups","number":360}
{"head":"feat/m-autopilot/t-206-playwright-harness","merged_at":"2026-12-24T19:38:15Z","number":357}
```

One PR, then its diff:

```
{"additions":730,"body":"`scripts/cloud-setup.sh` installs what a cloud session needs ...","changed_files":13,"deletions":37, ...}
diff --git a/.claude/hooks/session-db-remote.sh b/.claude/hooks/session-db-remote.sh
```

The diff-stat sync with the real `gh`, database write replaced by a print, ledger empty so it has to page:

```
gh api repos/{owner}/{repo}/pulls?state=all&per_page=100&page=1 --jq [...] -> 100 PRs
gh api repos/{owner}/{repo}/pulls?state=all&per_page=100&page=2 --jq [...] -> 100 PRs
gh api repos/{owner}/{repo}/pulls?state=all&per_page=100&page=3 --jq [...] -> 100 PRs
gh api repos/{owner}/{repo}/pulls?state=all&per_page=100&page=4 --jq [...] -> 59 PRs
gh api repos/{owner}/{repo}/pulls/37 -> one PR
T-010 { filesChanged: 12, linesAdded: 237, linesRemoved: 144 }
```

Opening a PR (`-f title= -f head= -f base= -F body=@file`, `--jq .html_url`):

```
https://github.com/AWM-Development/QuestLog/pull/361
```

## Exit condition check

- Tests, typecheck, lint: above. Only `packages/observability` tests ran locally, the one package whose code changed.
- `grep -rnE "gh (pr|issue) " .claude Docs/tickets/*.md`: no matches. In `packages/*/src` the matches are hook test inputs, which run nothing.
- Each replacement run once: above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. No retries.

## Anything Alex must decide

- Not verified in a cloud session: that `gh` is installed there and fills `{owner}/{repo}` from the proxy remote. Setting `GH_REPO` would cover the second.
- The shift hook (`shift-limits.ts`) lets `gh pr create` and `gh pr comment` run after the deadline but refuses any `gh api` with `-f` or `-F`, so opening a PR by REST during wrap-up is blocked. Left unchanged here.
