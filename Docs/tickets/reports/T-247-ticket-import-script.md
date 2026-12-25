# T-247 — Import tickets, gates and history into GitHub issues

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-247-ticket-import-script
**Diff:** 7 files: the script, its tests, the wrapper, `knip.jsonc` and three wrap-up files
**Complexity tier:** L
**Strategy-gate flag:** yes

## What shipped

`scripts/import-tickets.sh` plans the move of every ticket and gate onto GitHub and prints it. With `--write --repo owner/name` it performs it, pacing writes and stopping cleanly on a rate limit.

## Test evidence

Red first: the new test file failed to load (`Failed to load url ./import-tickets.js`); the task-id milestone test then failed on its own (`expected [ 'T-020', 'T-021', 'T-022', 'T-023' ] to deeply equal [ 'T-022', 'T-023' ]`). Green:

```
pnpm lint       Tasks: 9 successful, 9 total
pnpm typecheck  Tasks: 9 successful, 9 total
pnpm build      Tasks: 4 successful, 4 total
packages/ci     Test Files 30 passed (30), Tests 1139 passed (1139)
dead-code guard passed, no new findings

packages/ci, src/import-tickets.test.ts alone:
 ✓ src/import-tickets.test.ts (49 tests)
   ✓ the command line > reads and writes only the --repo repository 
   ✓ the command line > ends with the counts on an error page 
   ✓ the command line > is a dry run with --repo alone 
   ✓ the command line > runs as a dry run from scripts/import-tickets.sh 
   ✓ the command line > takes a ship date from when the file arrived in done/ 
 Test Files  1 passed (1)
      Tests  49 passed (49)
```

Dry run against this repository (no write):

```
863 writes
  create-label: 16
  create-milestone: 13
  create-issue: 245
  close-issue: 184
  label-pr: 180
  milestone-pr: 159
  add-dependency: 62
  close-milestone: 4
No milestone (29): T-043, T-044, T-045, T-052, T-060, T-061, T-062, T-064, T-068, T-091, T-092, T-093, T-094, T-097, T-098, T-099, T-103, T-132, T-133, T-135, T-136, T-137, T-145, T-147, T-154, T-180, T-181, T-255, G-050
Not read cleanly (3):
  T-039: unreadable Model "Fable or Opus, interactive", no model label
  T-040: unreadable Model "Fable or Opus, interactive (or draft-then-review, per banner above)", no model label
  T-132: unreadable Model "Fable or Opus, interactive — see banner above", no model label
```

## Exit condition check

- Tests, typecheck, lint: above.
- Second run makes no create call: "writes nothing the second time" (no write call at all).
- Dry run makes no write call: "makes no write call and prints every planned write", and "is a dry run with --repo alone" against a fake `gh`.
- Open, done, won't-fix, blocked and gate fixtures: the "an import into an empty repository" tests.
- Rehearsal in a scratch repository: **not run**. `--write` was never run against any real repository; the orchestrator rehearses (T-253). The write calls are tested only against fakes. A rehearsal in an empty repository also has no merged PRs, so it will not exercise the two PR writes.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The one rework: the first dry run left 52 tickets without a milestone, against the plan's estimate of about 14, because many refs name only a task id.

After review: a blocker named twice on one line was planned twice, and the fake API accepted the repeat. Red for that fix and the four small ones: `12 failed | 37 passed (49)`.

**Retry log:** 0 retries.

## Anything Alex must decide

- A ref naming only a task id (`M-OBS.1`) takes the milestone of the doc that defines it. The plan says "the doc its ref names"; this reads an id as naming its doc. It gives 23 tickets a milestone they would otherwise lack.
- Re-running reopens a closed issue whose file is still open. Right while files are the source; see the implementation note.
- Searches before writing: `listIssueTickets`, `listBlockers`, `listPulls`, `ticketOf`, `ghList`, `ticketPriority`, `parseBlockedOn`, `parseGatedOn`, `resolveRepoRoot`, `isEntryPoint` are reused.
