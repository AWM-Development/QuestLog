# T-261 — Every failed read in a shift says what went wrong

Milestone ref: M-AUTOPILOT.41 (`Docs/milestones/MILESTONES_V1_6_MCP.md`)

Complexity tier: M

Strategy-gate flag: no

Priority: P1

Self-filed: bug

Branch: feat/m-autopilot/t-261-clear-read-failure-reasons

Context files (load ONLY these):
  - packages/ci/src/write-shift-record.ts
  - packages/ci/src/write-shift-record.test.ts
  - packages/ci/src/morning-facts.ts
  - packages/ci/src/morning-facts.test.ts
  - packages/ci/src/issues.ts
  - packages/ci/src/pulls.ts (`commandLines`)

Mockup: none

Runner: claude-code

Model: sonnet

Scope: Since T-258 the shift record gives GitHub's own reason when it can't read the issues. Alex doesn't want problems hidden, and the review of T-258 (#414) found these left:
  1. An issue with two labels of one kind gives only "no reason given". Name the issue number and the label kind, and no issue text.
  2. When `gh` ends without a message, give its exit status or the signal that stopped it.
  3. A read that fails once and then works leaves no trace. Record it under Problems as a retry that worked, without marking anything unknown.
  4. Give `gh` and `git` calls a time limit, so one that hangs is reported and the record is still written.
  5. The morning facts put an error's whole message in `errors`. Use the same short reason as the shift record, from one shared function.

Out of scope: Retrying other reads. The report's layout.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with a stand-in `gh`, each of the five cases shows its reason in the record or the morning facts' `errors`, as it applies
  - no issue title or body reaches either, including when `gh` prints something that isn't JSON

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_6_MCP.md (M-AUTOPILOT.41), the wrap-up
  files in `AGENTS.md`, and a ticket report. This changes factory controls, so Alex merges the PR.
