# T-672 — Wiki folder, and CI publishes it to GitHub

**Outcome:** shipped (the live publish is unverified until after merge)
**Branch:** feat/m-autopilot/t-672-wiki-folder-and-publishing
**Diff:** 11 files: the six in the plan's scope (`Docs/wiki/` holds three pages) plus the changelog, note and this report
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

## Live check for Alex, after merge

1. On GitHub, open the Wiki tab and create the first page (any text; the publish replaces it).
2. Actions → Publish Wiki → Run workflow, leaving `dry_run` ticked. It should list the pages to add or change and end with "Dry run: nothing was pushed."
3. Run it again with `dry_run` unticked. Then check that the wiki shows Home, Page format and the sidebar.
4. A dry run only shows that the token can read. If the real run says the push to the wiki was refused, or the clone fails although the first page exists, the workflow's token is not enough: send the log to a session. It would take a credential that you create and add as an Actions secret, and a change to the workflow to use it.

The merge itself touches `Docs/wiki/`, so it starts a publish. Until step 1 is done that run fails with a message asking for the first page. If step 1 is done before merging, the merge publishes for real without a dry run first, replacing whatever the wiki holds.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One lint and typecheck fix in the new test. The draft PR was opened after the first code commit instead of at pickup.

**Retry log:** 1 retry: 1 mechanical_lint_typecheck.

## Anything Alex must decide

Merge approval: the workflow has write access. Nothing else.
