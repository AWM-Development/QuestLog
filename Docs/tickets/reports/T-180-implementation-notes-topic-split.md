# T-180 — Split IMPLEMENTATION_NOTES.md into topic files

**Outcome:** shipped
**Branch:** chore/m-pipeline/t-180-implementation-notes-topic-split
**Diff:** 15 files (docs only)
**Complexity tier:** D
**Strategy-gate flag:** yes

## What shipped

`Docs/implementation-notes/` holds the 116 entries in five topic files, with a `README.md` index. `Docs/IMPLEMENTATION_NOTES.md` is deleted and the living instructions point at the folder.

## Test evidence

`pnpm lint`, `pnpm typecheck`, `pnpm build`:

```
 Tasks:    9 successful, 9 total   (lint)
 Tasks:    9 successful, 9 total   (typecheck)
 Tasks:    4 successful, 4 total   (build)
```

`pnpm test`:

```
mcp                      Tests  187 passed (187)
observability            Tests  55 passed (55)
mcp-stdio                Tests  5 passed (5)
observability-dashboard  Tests  77 passed (77)
web                      Tests  262 passed (262)
core                     Tests  760 passed (760)
server                   Tests  228 passed (228)
ci                       Tests  1001 passed (1001)
 Tasks:    8 successful, 8 total
```

## Exit condition check

- The old file is gone and all six new files exist.
- Headings and blocks, compared against `develop`'s copy by script:

```
headings before: 116 after: 116 sorted lists identical: True duplicates after: 0
sha256 before cd2606b34ea2878b99a34e63af6a193c80e3bd9473973e7e2d7d8f7f7d5cf80d
sha256 after  cd2606b34ea2878b99a34e63af6a193c80e3bd9473973e7e2d7d8f7f7d5cf80d
blocks not byte-exact: 0 []
database 16 blocks, contiguous and in original order: True lines 207
pipeline-executor 42 blocks, contiguous and in original order: True lines 379
backend-services 40 blocks, contiguous and in original order: True lines 265
frontend 5 blocks, contiguous and in original order: True lines 45
tooling-infra 13 blocks, contiguous and in original order: True lines 134
```

- The README index has all 182 ids found in the old file. T-085 appeared only in the old header, so it points at no topic file.
- The README does not contain "at the start of every session".
- The archive command no longer names `Docs/IMPLEMENTATION_NOTES.md`.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan's placement covered every heading, so the move was one script and no entry had to be re-placed.

**Retry log:** 0 retries.

## Anything Alex must decide

Nothing. Left for a follow-up (outside this ticket's files):

- Root `README.md`, code and config comments and CI files still name the old path. `packages/ci/src/guard-utils.ts` cites it by line number, which the new index can't resolve.
- The write-obligation step in `ci.yml` does not count an edit to a topic file as an implementation note; a note in `implementation-notes.d/` still counts.
- The archive command's last step still mentions a 300-line CI warning that `ci.yml` does not have.
