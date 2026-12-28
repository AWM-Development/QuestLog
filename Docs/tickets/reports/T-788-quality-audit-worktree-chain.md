# T-788 — quality-audit worktree chain and not-planned skips

**Outcome:** shipped
**Branch:** fix/m-autopilot/t-788-audit-worktree-chain
**Diff:** `.claude/commands/quality-audit.md` plus wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`.claude/commands/quality-audit.md`: the `worktree add` line in § 1 step 4 now ends with `&&`. § 6 skips a finding that matches a ticket closed as not planned, matched by file and problem, and § 7 names that ticket for each such skip. Both § 6 ticket searches, open and closed, match the ticket definition in `TICKET_SPEC.md`.

## Test evidence

Prose-only change, so the ticket's two cases were run for real. The shell cases use a `pnpm` stub, and the provisioning step is echoed rather than run, so no database is touched.

Red (before the fix), with a worktree already at the audit path:

```
fatal: '/home/user/QuestLog/tmp/worktrees/quality-audit' already exists
STUB pnpm RAN: install --frozen-lockfile --prefer-offline
STUB provision would run here (not executed)
exit=0
```

Green (after the fix), same setup, same block with `&&`:

```
fatal: '/home/user/QuestLog/tmp/worktrees/quality-audit' already exists
exit=128
```

### Dry run

A throwaway local branch (`trial/t-788-plant`), never pushed and since deleted, with one commit on top of `37441390`: a "Durations" section in `.claude/rules/observability-dashboard.md` and its `.cursor` mirror naming `apps/observability-dashboard/src/lib/format-duration.ts`, which does not exist. Run as `--dry-run --since 37441390`, by following the command file by hand, with checks 4 and 5 left out.

#549 is the only ticket closed as not planned, and nothing real on the branch matches it. So the closed search was run for real and one **stand-in** result was added to it. It is not a real issue:

```
{"number":0,"title":"STAND-IN: the dashboard rules name a formatter file that doesn't exist","state_reason":"not_planned","body":".claude/rules/observability-dashboard.md names apps/observability-dashboard/src/lib/format-duration.ts, which doesn't exist."}
```

The report the run wrote, whole:

~~~~markdown
# Quality audit 2026-12-28 (dry run)

Range: 37441390c874a947ab26dcbd438453bc463d3470 .. dac0327d3b19605b98496b4d53ad30e246682df3

Trial: the end commit is a throwaway local commit with one planted finding. Checks 4 and 5 were left out. One of the closed not-planned results is a stand-in, not a real issue.

## Findings, by value

Nothing to file. No ticket or gate drafted.

- Check 2, Simplify: not run, as the range changed nothing under `apps/`, `packages/` or `scripts/`.
- Check 3, Patterns: one finding, listed under Skipped.

## Skipped

- Patterns: `.claude/rules/observability-dashboard.md` and its mirror `.cursor/rules/observability-dashboard.mdc` name `apps/observability-dashboard/src/lib/format-duration.ts`, which does not exist at the end commit (`formatDuration` is in `src/features/trends/utils/format.ts`). Matches a ticket closed as not planned: **stand-in #0, "The dashboard rules name a formatter file that doesn't exist"** (stand-in search result, not a real issue).
- Open tickets #632, #633 and #634 (T-234 to T-236) name the dashboard rules file for a different problem (styling), so they cover nothing here.
- The real closed search returned one not-planned ticket, #549 (T-138, `CLAUDE_PROJECT_DIR` default), which matches nothing here.

## Didn't finish

- Check 4, flaky tests: left out of this trial. Owes 37441390..dac0327d.
- Check 5, performance: left out of this trial. Owes 37441390..dac0327d. No timings file.
~~~~

`issues/` held no draft. The audit worktree was made by the § 1 block and removed per § 8, and `git status --porcelain` in the trial checkout was empty before and after.

Not exercised: `/simplify` (the planted range changes no directory check 2 looks at), checks 4 and 5, a real run, and a not-planned match against a real issue.

## Exit condition check

- Worktree already at the path, block stops at the first line: shown above (exit 128, no `pnpm` line).
- Planted finding matching a closed not-planned ticket drafts no issue and lists it as skipped: the dry-run report above, against a stand-in ticket.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The change itself is small. Most of the work was in setting up a safe red case and the dry run. **Retry log:** 0 retries.
