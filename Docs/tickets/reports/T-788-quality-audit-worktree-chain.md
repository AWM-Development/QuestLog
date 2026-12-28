# T-788 — quality-audit worktree chain and not-planned skips

**Outcome:** shipped
**Branch:** fix/m-autopilot/t-788-audit-worktree-chain
**Diff:** `.claude/commands/quality-audit.md` plus wrap-up files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`.claude/commands/quality-audit.md`: the `worktree add` line in § 1 step 4 now ends with `&&`. § 6 skips a finding that matches a ticket closed as not planned, matched by file and problem, and § 7 names that ticket for each such skip.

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

Dry run of the § 6 match: the closed not-planned search returns one issue, #549 (T-138, `CLAUDE_PROJECT_DIR` default). A planted finding on `scripts/worktree-postgres-env.sh` matched it. The skip line reads `#549 T-138 — Runner-neutral CLAUDE_PROJECT_DIR default — WON'T FIX`, and no issue draft was written (`issues/` is empty).

Not run: the full `/quality-audit` dry run. Checks 2–5 and the state-file and PR steps of § 7 were not run. The dry run covered only the § 6 match, with a planted finding and the real closed-issue search.

## Exit condition check

- Worktree already at the path, block stops at the first line: shown above (exit 128, no `pnpm` line).
- Planted finding matching a closed not-planned ticket drafts no issue and lists it as skipped: shown above, with #549 as the match. The stand-in is the real ticket, not a stand-in result.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The change itself is small. Most of the work was in setting up a safe red case, since a real provisioning run would touch databases.
