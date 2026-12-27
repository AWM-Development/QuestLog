# T-742 — Stat block text has stray marks and runs paragraphs together

**Outcome:** shipped
**Branch:** fix/m-statblock/t-742-stat-block-text-fixes
**Diff:** `stat-block-render.service.ts`, its test, the T-177 note, plus wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`renderMarkdown` drops nested empty emphasis and empty list items, and keeps the line breaks between the words of a plain-text field value. Inside `<strong>`, `<b>`, `<em>` or `<i>` those breaks are spaces. A value containing an HTML tag, and breaks or spaces at either end of any value, are treated as before. Three comments are now pointers to the T-177 note.

## Test evidence

```
first pass, red:              Tests  11 failed | 23 passed (34)
review fixes, red:            Tests  13 failed | 34 passed (47)
green:                        Tests  47 passed (47)
pnpm lint                     Tasks: 9 successful, 9 total
pnpm typecheck                Tasks: 9 successful, 9 total
pnpm build                    Tasks: 4 successful, 4 total
pnpm test                     Tasks: 8 successful, 8 total
  core 910, ci 1428, web 365, server 359, mcp 240,
  observability-dashboard 77, observability 64, mcp-stdio 5
```

The old and new `renderMarkdown` were also run side by side over templates and values. The differences seen were dropped empty items and empty emphasis, and kept value breaks.

## Exit condition check

- Tests, typecheck, lint: above.
- A test for each of the first three notes: "leaves no asterisks from nested empty emphasis", "drops an empty list item", "keeps the line breaks in …".
- The full-monster test passes with `EXPECTED` unedited.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

**Retry log:** 3 retries: 1 mechanical_lint_typecheck (test formatting), 1 genuine_bug_caught_by_review (value breaks in emphasis and HTML values, and trimming), 1 wrong expectation in a new test.

## Anything Alex must decide

Nothing. Left as before: an empty list item whose closing tag is left out still takes the following text. New, outside the ticket: a template that writes markdown asterisks itself around a placeholder (`**{{description}}**`) shows them literally if the value has a blank line, since only HTML emphasis tags are recognised.
