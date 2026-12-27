# T-742 — Stat block text has stray marks and runs paragraphs together

**Outcome:** shipped
**Branch:** fix/m-statblock/t-742-stat-block-text-fixes
**Diff:** `stat-block-render.service.ts`, its test, the T-177 note, plus wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`renderMarkdown` drops nested empty emphasis and empty list items, and keeps the line breaks inside a field's value. Each value is trimmed, so a break at its end can't split emphasis, a bullet or a heading from its text. Three comments are now pointers to the T-177 note.

## Test evidence

```
red, service as on develop:   Tests  11 failed | 23 passed (34)
green:                        Tests  34 passed (34)
pnpm lint                     Tasks: 9 successful, 9 total
pnpm typecheck                Tasks: 9 successful, 9 total
pnpm build                    Tasks: 4 successful, 4 total
pnpm --filter @questlog/core test
                              Test Files  47 passed (47)
                              Tests  891 passed (891)
```

The four "drops the line breaks around a value" cases passed before too; they guard the trim.

## Exit condition check

- Tests, typecheck, lint: above.
- A test for each of the first three notes: "leaves no asterisks from nested empty emphasis", "drops an empty list item", "keeps the line breaks in …".
- The full-monster test passes with `EXPECTED` unedited.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

**Retry log:** 1 retry: mechanical_lint_typecheck (test formatting).

## Anything Alex must decide

Nothing. Two cases are outside the plan and unchanged: an empty list item whose closing tag is left out still takes the following text, and emphasis around a value of several paragraphs is not valid markdown.
