# T-252 — Specs, commands and agent instructions use issues

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-252-pipeline-docs-use-issues
**Diff:** Markdown only
**Complexity tier:** D
**Strategy-gate flag:** yes

## What shipped

`TICKET_SPEC.md` § "Tickets as GitHub issues" and `GATE_SPEC.md` § "Gates as GitHub issues" hold the rules once. `COMMANDS.md` lists the REST calls. Every other instruction points at them. The mandate's must-approve list matches `human-list-guard.ts`.

The executor routine has a size cap in `write-shift-record.test.ts`, so its issue steps live in `TICKET_SPEC.md` § "In a shift". The routine holds the pointer and the blocked-label step, and a few sentences were tightened to fit.

## Test evidence

`pnpm lint`, `pnpm typecheck` and `pnpm build` succeeded. `pnpm test` on the final text, exit code 0:

```
@questlog/ci:test:  ✓ src/write-shift-record.test.ts (47 tests) 314ms
@questlog/ci:test:  ✓ src/human-list-guard.test.ts (148 tests) 23039ms
@questlog/ci:test:  ✓ src/scope-guard.test.ts (70 tests) 5561ms
@questlog/mcp-stdio:test:  Test Files  2 passed (2)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/mcp:test:  Test Files  34 passed (34)
@questlog/mcp:test:       Tests  214 passed (214)
@questlog/observability-dashboard:test:  Test Files  15 passed (15)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/web:test:  Test Files  47 passed (47)
@questlog/web:test:       Tests  293 passed (293)
@questlog/server:test:  Test Files  21 passed (21)
@questlog/server:test:       Tests  319 passed (319)
@questlog/observability:test:  Test Files  11 passed (11)
@questlog/observability:test:       Tests  57 passed (57)
@questlog/core:test:  Test Files  43 passed (43)
@questlog/core:test:       Tests  830 passed (830)
@questlog/ci:test:  Test Files  30 passed (30)
@questlog/ci:test:       Tests  1224 passed (1224)
```

## Exit condition check

- Tests, typecheck and lint: above.
- No instruction to scan for the next number without `files`: `git grep -niE 'next unused'` over the files in scope hits `ticket-writer/SKILL.md` lines 36 and 54, and both say they apply to `files` only. The claim-by-push text in `GATE_SPEC.md`, `TICKET_SPEC.md` and `ungate/SKILL.md` says the same.
- Every changed file is `.md`: `git diff --name-only origin/develop...HEAD`.

The plan's scan, hits per file:

```
   4 .claude/agents/implementer.md
   1 .claude/commands/archive-implementation-notes.md
  19 .claude/commands/lineup.md
  14 .claude/commands/morning-review.md
   3 .claude/commands/promote-execute.md
   4 .claude/commands/promote.md
   1 .claude/commands/ungate.md
   1 .claude/skills/orchestrate/SKILL.md
  10 .claude/skills/ticket-writer/SKILL.md
  11 .claude/skills/ungate/SKILL.md
   3 AGENTS.md
   2 Docs/AUTOPILOT_MANDATE.md
   4 Docs/tickets/BLOCKED_TEMPLATE.md
   8 Docs/tickets/COMMANDS.md
   8 Docs/tickets/EXECUTOR_ROUTINE.md
  15 Docs/tickets/GATE_SPEC.md
   4 Docs/tickets/REPORT_TEMPLATE.md
  32 Docs/tickets/TICKET_SPEC.md
   1 REVIEW.md
```

Hits left as they were:

- Ids used as placeholders for one known ticket or gate (PR titles, changelog and report file names, `/promote`, `/promote-execute`, `/morning-review` arguments, output templates): ids keep the `T-###` form with issues. This covers all hits in `promote-execute.md`, `ungate.md` and most of `REPORT_TEMPLATE.md`.
- Folder names inside file steps: each file holding them now says what replaces them with issues. They stay because the file instructions are not removed.
- `TICKET_SPEC.md`'s file lifecycle, milestone tags and won't-fix text, and `GATE_SPEC.md`'s file lifecycle: covered by the new sections, which win with issues.

`.claude/commands/executor.md`, `command-help.md`, `repo-audit.md`, `skills/investigate`, `skills/tdd-loop` and `agents/orchestrator.md` needed no change.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The routine's size cap was found by the full test run, after the first edit. 2 retries: 2 genuine_bug_caught_by_test (the size cap, then a phrase a test expects in the routine).

## Anything Alex must decide

- A blocked ticket's report goes in `Docs/tickets/reports/` with issues, following G-059's "reports stay in the repo". See the implementation note.
- The REST calls that write to issues were not run from this session; only reads of the dependency endpoints were.
- The M-AUTOPILOT.36 box is left for the bookkeeping PR.
