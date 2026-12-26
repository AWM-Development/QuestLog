# T-672 — Wiki folder, and CI publishes it to GitHub

**Outcome:** shipped (the live publish is unverified until after merge)
**Branch:** feat/m-autopilot/t-672-wiki-folder-and-publishing
**Diff:** 10 files: the six in the plan's scope (`Docs/wiki/` holds three pages) plus the changelog and this report
**Complexity tier:** M
**Strategy-gate flag:** yes (`G-061`, resolved)

## What shipped

`Docs/wiki/` (home page, sidebar, page format), `scripts/publish-wiki.sh`, and a `Publish Wiki` workflow that makes the GitHub wiki match the folder after a merge to `develop` that touches it, or by hand with a dry run by default.

## Test evidence

Before the script and pages existed: `Test Files  1 failed (1)`, `Tests  16 failed (16)`.

After, `pnpm lint --force`, `pnpm typecheck --force`, `pnpm build --force` and `pnpm run test --force`, nothing replayed from cache:

```
lint       Tasks: 9 successful, 9 total
typecheck  Tasks: 9 successful, 9 total
build      Tasks: 4 successful, 4 total
test       Tasks: 8 successful, 8 total
@questlog/ci:test:  ✓ src/publish-wiki.test.ts (16 tests) 33327ms
  @questlog/ci                       Tests  1256 passed (1256)
  @questlog/core                     Tests   839 passed (839)
  @questlog/server                   Tests   319 passed (319)
  @questlog/web                      Tests   293 passed (293)
  @questlog/mcp                      Tests   219 passed (219)
  @questlog/observability-dashboard  Tests    77 passed (77)
  @questlog/observability            Tests    57 passed (57)
  @questlog/mcp-stdio                Tests     5 passed (5)
```

`actionlint` passes on the new workflow.

## Exit condition check

All against a local bare repository, in `packages/ci/src/publish-wiki.test.ts`:

- First publish copies every page: "first publishes every page, dropping what the folder lacks".
- A second changes nothing: "makes no commit when nothing changed".
- Deleting a page removes it: "removes a deleted page and updates a changed one".
- The dry run pushes nothing: "lists what would change in a dry run and pushes nothing".
- Links in `Home.md` and `_Sidebar.md` name pages that exist: the `Docs/wiki` tests.
- Refusal when `Docs/wiki/` or `Home.md` is missing, before any clone, real and dry run: "refuses before cloning when …".
- Deferred: the live publish, below. The workflow file itself has no test, and no run of it has happened.

## Which credential can push

Unknown until after merge. The workflow uses its own token with `contents: write`. No credential was created or stored.

## Live check for Alex

The wiki's first page already exists, so merging publishes for real straight away: there is no dry run first, and `Home.md` replaces that page. The wiki ends up holding only the `.md` files in `Docs/wiki/`.

1. Merge.
2. Actions → Publish Wiki: check that the run passed, and that the wiki shows Home, Page format and the sidebar.
3. If the push or the clone was refused, the workflow's token is not enough: send the log to a session. It would take a credential that you create and add as an Actions secret, and a change to the workflow to use it.

A later manual run is a dry run unless `dry_run` is unticked.

## Review follow-up

`origin/develop` merged in. The script now stops unless the copy succeeded and `Home.md` is staged, publishes `*.md` only, and has tests for the failing copy (real and dry run), the ignore rule and the redaction. The note file was removed: its reasons are comments in the workflow and script.

`pnpm lint --force` and `pnpm typecheck --force` (9/9 each), `actionlint`, and the whole `@questlog/ci` suite:

```
 ✓ src/publish-wiki.test.ts (20 tests) 38185ms
 Test Files  31 passed (31)
      Tests  1274 passed (1274)
```

With the guard removed, the two failing-copy tests fail (`Tests  2 failed | 18 passed (20)`); with `set -e` removed too, they still fail. The full-suite totals above are from before the merge.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One lint and typecheck fix in the new test. The draft PR was opened after the first code commit instead of at pickup.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck.

## Anything Alex must decide

Merge approval: the workflow has write access. Nothing else.
