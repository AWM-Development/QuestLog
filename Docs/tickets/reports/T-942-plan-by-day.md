# T-942 — Plan by day on Opus, run the night on Sonnet

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-942-plan-by-day
**Diff:** 23 files changed, 669 insertions(+), 95 deletions(-), plus this report
**Complexity tier:** L
**Strategy-gate flag:** no

## What shipped

A `planner` agent on Opus writes and checks plans, and `/plan-next` (also run by `/ungate`) has it plan the next tickets that can start. A shift picks only planned tickets, says which plans list a file changed since they were written or checked, and its orchestrator now runs on Sonnet.

## Test evidence

Red, before the code:

```
pick-tickets.test.ts     Tests  27 failed | 89 passed (116)
shift-limits.test.ts     Tests  2 failed | 1 passed | 280 skipped (283)   (-t planner)
```

The one that passed already is the refusal of a `planner` for the spend cap and minute 85: the old hook refused every new agent there.

Green:

```
pick-tickets.test.ts     Tests  116 passed (116)
shift-limits.test.ts     Tests  283 passed (283)
pnpm lint                Tasks: 10 successful, 10 total
pnpm typecheck           Tasks: 10 successful, 10 total
pnpm build               Tasks: 4 successful, 4 total
 ✓ src/pick-tickets.test.ts (116 tests) 174275ms
 ✓ src/write-shift-record.test.ts (107 tests) 44641ms
packages/ci pnpm test    Test Files  2 failed | 37 passed (39)
                         Tests  3 failed | 1832 passed (1835)
```

The three failures are the known local ones: two in `lane-databases.test.ts` (T-848) and `measure-performance.test.ts` "a search slowed on purpose" without Postgres. `shift-limits.test.ts` ran with a throwaway Vitest config without `packages/core`'s database setup, as no Postgres could start here. The rest of `packages/core` is left to CI. The gate, scope, duplicate, boundary and dead-code guards pass.

`bash scripts/start-shift.sh --dry-run`, run on this branch with its draft PR open:

```
mode: holiday
limits: 2 lanes, 30 USD, 8 tickets, 120 minutes (2 shifts a day, 5h apart)
BUDGET_OK 0.00/30 USD, 0/8 tickets, mode holiday
no ticket to pick
skip  T-955  opened by github-actions[bot], not the ticket author
skip  S-4  not labelled status:ready
skip  S-8  has a blocked report
skip  T-039  marked not eligible for unattended runs
skip  T-040  only Alex can do it
skip  T-178  blocked on T-772
skip  T-187  blocked on T-178
skip  T-207  marked not eligible for unattended runs
skip  T-661  is a gate
skip  T-662  is a gate
skip  T-665  is a gate
skip  T-666  is a gate
skip  T-668  is a gate
skip  T-772  only Alex can do it
skip  T-823  only Alex can do it
skip  T-830  is a gate
skip  T-840  is a gate
skip  T-851  is a gate
skip  T-853  blocked on T-852
skip  T-854  blocked on T-853
skip  T-855  blocked on T-853
skip  T-856  blocked on T-852
skip  T-857  blocked on T-853, T-854, T-855, T-856
skip  T-858  blocked on T-857
skip  T-859  blocked on T-858
skip  T-860  blocked on T-859
skip  T-875  blocked on T-946
skip  T-876  blocked on T-875, T-946
skip  T-877  blocked on T-876
skip  T-878  blocked on T-877
skip  T-879  blocked on T-876
skip  T-881  blocked on T-878, T-882
skip  T-882  blocked on T-877, T-878, T-879, T-880
skip  T-883  blocked on T-878, T-882
skip  T-884  blocked on T-883
skip  T-887  blocked on T-880
skip  T-888  blocked on T-887, T-883, T-900
skip  T-889  blocked on T-888
skip  T-890  blocked on T-889, T-881
skip  T-891  blocked on T-888
skip  T-892  blocked on T-888
skip  T-893  blocked on T-892
skip  T-894  blocked on T-887
skip  T-895  blocked on T-894
skip  T-896  blocked on T-894
skip  T-901  blocked on T-884, T-888, T-900
skip  T-902  blocked on T-880
skip  T-903  blocked on T-902, T-878
skip  T-904  blocked on T-901, T-902, T-903
skip  T-905  blocked on T-904, T-887
skip  T-906  blocked on T-881, T-882, T-903, T-904
skip  T-907  blocked on T-891, T-906
skip  T-908  blocked on T-832, T-835, T-887
skip  T-909  blocked on T-906, T-907, T-908
skip  T-911  blocked on T-880
skip  T-912  blocked on T-911
skip  T-913  blocked on T-911, T-912, T-906
skip  T-914  blocked on T-913
skip  T-915  blocked on T-881, T-882
skip  T-917  blocked on T-916
skip  T-918  blocked on T-915, T-917, T-887, T-888, T-894
skip  T-919  blocked on T-918
skip  T-923  blocked on T-882, T-915
skip  T-924  blocked on T-923, T-904, T-906
skip  T-925  blocked on T-923, T-887, T-911
skip  T-926  blocked on T-923, T-887, T-888, T-916
skip  T-927  blocked on T-925, T-919
skip  T-928  blocked on T-883, T-888, T-908
skip  T-929  blocked on T-883, T-203
skip  T-930  blocked on T-929, T-889, T-916
skip  T-931  blocked on T-888, T-905
skip  T-932  blocked on T-878, T-889
skip  T-933  blocked on T-923, T-928, T-929, T-930, T-932, T-909, T-915
skip  T-935  is a gate
skip  T-936  is a gate
skip  T-937  is a gate
skip  T-938  is a gate
skip  T-939  is a gate
skip  T-940  is a gate
skip  T-942  not labelled status:ready
skip  T-051  not labelled status:ready
skip  T-063  PR #109 was closed without merge; runs only when Alex names it
skip  T-181  blocked on T-675, T-676, T-677, T-804, T-870, T-871, T-872, T-873
skip  T-815  blocked on T-946
skip  T-834  blocked on T-832
skip  T-835  blocked on T-832
skip  T-836  blocked on T-845
skip  T-837  blocked on T-836
skip  T-838  blocked on T-837
skip  T-839  blocked on T-838
skip  T-841  not labelled status:ready
skip  T-842  not labelled status:ready
skip  T-843  not labelled status:ready
skip  T-846  blocked on T-845
skip  T-861  blocked on T-857
skip  T-862  blocked on T-861, T-895
skip  T-863  blocked on T-861
skip  T-865  blocked on T-857, T-864
skip  T-866  blocked on T-861
skip  T-870  blocked on T-707, T-946
skip  T-871  blocked on T-707
skip  T-897  blocked on T-896
skip  T-898  blocked on T-897, T-895
no plan yet: S-6, S-7, S-9, T-203, T-675, T-676, T-677, T-779, T-804, T-832, T-845, T-852, T-880, T-900, T-910, T-916, T-946, T-202, T-226, T-232, T-238, T-243, T-254, T-256, T-703, T-707, T-708, T-718, T-720, T-730, T-731, T-732, T-734, T-740, T-745, T-752, T-754, T-755, T-767, T-768, T-770, T-780, T-782, T-795, T-798, T-802, T-807, T-809, T-812, T-817, T-818, T-819, T-848, T-864, T-872, T-873, T-952
```

`bash scripts/start-shift.sh --dry-run --plan missing`:

```
mode: holiday
limits: 2 lanes, 30 USD, 8 tickets, 120 minutes (2 shifts a day, 5h apart)
BUDGET_OK 0.00/30 USD, 0/8 tickets, mode holiday
pick  S-6  P2  sonnet  plan: none yet
pick  S-7  P2  sonnet  plan: none yet
pick  S-9  P2  sonnet  plan: none yet
pick  T-203  P1  sonnet  delete_source MCP tool (permanent, preview/confirm)
      files: packages/core/src/services/source.service.ts, packages/core/src/db/schema/tables.ts, packages/core/src/services/write-request.service.ts, packages/core/src/services/chunk-history.service.ts, packages/core/src/services/import.service.ts, packages/core/src/services/storage.service.ts, packages/mcp/src/tools/archive-entity.ts, packages/mcp/src/tools/confirm-ingest-entities.ts, apps/server/src/routers/source.ts, packages/shared/src/validators/mcp.ts, packages/mcp/src/server.ts, packages/mcp/src/tools/campaign-scoping.test.ts
      plan: none yet
pick  T-779  P1  sonnet  Turbo can replay an old test pass after a shared package changes
      files: turbo.json, packages/shared/package.json, apps/web/package.json
      plan: none yet
pick  T-832  P1  sonnet  Session logging links the wrong entities
      files: packages/core/src/services/entity.service.ts, packages/core/src/services/entity.service.test.ts, packages/core/src/services/entity-candidate-detection.service.ts, packages/core/src/services/detector-registry.service.ts, packages/core/src/services/continuity.service.ts, packages/mcp/src/tools/log-session.ts, apps/web/src/features/session-log/components/editor/DetectedEntitiesPanel.tsx
      plan: none yet
pick  T-238  P2  sonnet  `borrow_entity` drops a monster's stat block
      files: packages/mcp/src/tools/borrow-entity.ts, packages/mcp/src/tools/borrow-entity.test.ts, packages/shared/src/validators/entity.ts, packages/mcp/src/content/tool-descriptions.ts
      plan: none yet
pick  T-254  P2  sonnet  Labels on the chat and session screens match what they show
      files: apps/web/e2e/page-checks.ts, apps/web/e2e/campaigns.e2e.ts, apps/web/e2e/seed.ts, apps/web/src/features/session-log/components/editor/SessionEmptyState.tsx, apps/web/src/layouts/Rail.tsx
      plan: none yet
skip  T-955  opened by github-actions[bot], not the ticket author
skip  S-4  not labelled status:ready
skip  S-8  has a blocked report
skip  T-039  marked not eligible for unattended runs
skip  T-040  only Alex can do it
skip  T-178  blocked on T-772
skip  T-187  blocked on T-178
skip  T-207  marked not eligible for unattended runs
skip  T-661  is a gate
skip  T-662  is a gate
skip  T-665  is a gate
skip  T-666  is a gate
skip  T-668  is a gate
skip  T-675  shares Docs/wiki/ with PR #956
skip  T-676  shares Docs/wiki/ with PR #956
skip  T-677  shares Docs/wiki/ with PR #956
skip  T-772  only Alex can do it
skip  T-804  shares Docs/wiki/ with PR #956
skip  T-823  only Alex can do it
skip  T-830  is a gate
skip  T-840  is a gate
skip  T-845  shares packages/core/src/services/storage.service.ts with T-203
skip  T-851  is a gate
skip  T-852  shares packages/core/src/db/schema/tables.ts with T-203
skip  T-853  blocked on T-852
skip  T-854  blocked on T-853
skip  T-855  blocked on T-853
skip  T-856  blocked on T-852
skip  T-857  blocked on T-853, T-854, T-855, T-856
skip  T-858  blocked on T-857
skip  T-859  blocked on T-858
skip  T-860  blocked on T-859
skip  T-875  blocked on T-946
skip  T-876  blocked on T-875, T-946
skip  T-877  blocked on T-876
skip  T-878  blocked on T-877
skip  T-879  blocked on T-876
skip  T-880  shares packages/core/src/services/entity.service.ts with T-832
skip  T-881  blocked on T-878, T-882
skip  T-882  blocked on T-877, T-878, T-879, T-880
skip  T-883  blocked on T-878, T-882
skip  T-884  blocked on T-883
skip  T-887  blocked on T-880
skip  T-888  blocked on T-887, T-883, T-900
skip  T-889  blocked on T-888
skip  T-890  blocked on T-889, T-881
skip  T-891  blocked on T-888
skip  T-892  blocked on T-888
skip  T-893  blocked on T-892
skip  T-894  blocked on T-887
skip  T-895  blocked on T-894
skip  T-896  blocked on T-894
skip  T-900  shares packages/core/src/services/entity.service.ts with T-832
skip  T-901  blocked on T-884, T-888, T-900
skip  T-902  blocked on T-880
skip  T-903  blocked on T-902, T-878
skip  T-904  blocked on T-901, T-902, T-903
skip  T-905  blocked on T-904, T-887
skip  T-906  blocked on T-881, T-882, T-903, T-904
skip  T-907  blocked on T-891, T-906
skip  T-908  blocked on T-832, T-835, T-887
skip  T-909  blocked on T-906, T-907, T-908
skip  T-910  shares .claude/agents/reviewer.md with PR #956
skip  T-911  blocked on T-880
skip  T-912  blocked on T-911
skip  T-913  blocked on T-911, T-912, T-906
skip  T-914  blocked on T-913
skip  T-915  blocked on T-881, T-882
skip  T-916  shares packages/core/src/db/schema/tables.ts with T-203
skip  T-917  blocked on T-916
skip  T-918  blocked on T-915, T-917, T-887, T-888, T-894
skip  T-919  blocked on T-918
skip  T-923  blocked on T-882, T-915
skip  T-924  blocked on T-923, T-904, T-906
skip  T-925  blocked on T-923, T-887, T-911
skip  T-926  blocked on T-923, T-887, T-888, T-916
skip  T-927  blocked on T-925, T-919
skip  T-928  blocked on T-883, T-888, T-908
skip  T-929  blocked on T-883, T-203
skip  T-930  blocked on T-929, T-889, T-916
skip  T-931  blocked on T-888, T-905
skip  T-932  blocked on T-878, T-889
skip  T-933  blocked on T-923, T-928, T-929, T-930, T-932, T-909, T-915
skip  T-935  is a gate
skip  T-936  is a gate
skip  T-937  is a gate
skip  T-938  is a gate
skip  T-939  is a gate
skip  T-940  is a gate
skip  T-942  not labelled status:ready
skip  T-946  shares Docs/wiki/Tickets-and-gates.md with PR #956
skip  T-051  not labelled status:ready
skip  T-063  PR #109 was closed without merge; runs only when Alex names it
skip  T-181  blocked on T-675, T-676, T-677, T-804, T-870, T-871, T-872, T-873
skip  T-202  shares packages/mcp/src/tools/archive-entity.ts with T-203
skip  T-226  shares packages/core/src/services/source.service.ts with T-203
skip  T-232  shares apps/server/src/routers/source.ts with T-203
skip  T-243  shares packages/shared/src/validators/entity.ts with T-238
skip  T-256  shares packages/mcp/src/content/tool-descriptions.ts with T-238
skip  T-703  over the ticket cap (room for 8)
skip  T-707  over the ticket cap (room for 8)
skip  T-708  over the ticket cap (room for 8)
skip  T-718  shares .claude/agents/reviewer.md with PR #956
skip  T-720  shares packages/mcp/src/server.ts with T-203
skip  T-730  over the ticket cap (room for 8)
skip  T-731  over the ticket cap (room for 8)
skip  T-732  shares packages/shared/src/validators/entity.ts with T-238
skip  T-734  over the ticket cap (room for 8)
skip  T-740  shares packages/mcp/src/content/tool-descriptions.ts with T-238
skip  T-745  shares Docs/tickets/EXECUTOR_ROUTINE.md with PR #956
skip  T-752  over the ticket cap (room for 8)
skip  T-754  over the ticket cap (room for 8)
skip  T-755  shares turbo.json with T-779
skip  T-767  over the ticket cap (room for 8)
skip  T-768  shares README.md with PR #956
skip  T-770  shares Docs/tickets/COMMANDS.md with PR #956
skip  T-780  over the ticket cap (room for 8)
skip  T-782  over the ticket cap (room for 8)
skip  T-795  over the ticket cap (room for 8)
skip  T-798  shares Docs/tickets/TICKET_SPEC.md with PR #956
skip  T-802  shares apps/web/e2e/seed.ts with T-254
skip  T-807  over the ticket cap (room for 8)
skip  T-809  over the ticket cap (room for 8)
skip  T-812  over the ticket cap (room for 8)
skip  T-815  blocked on T-946
skip  T-817  shares Docs/tickets/COMMANDS.md with PR #956
skip  T-818  shares packages/core/src/usage-capture/shift-limits.ts with PR #956
skip  T-819  shares Docs/wiki/Night-shift.md with PR #956
skip  T-834  blocked on T-832
skip  T-835  blocked on T-832
skip  T-836  blocked on T-845
skip  T-837  blocked on T-836
skip  T-838  blocked on T-837
skip  T-839  blocked on T-838
skip  T-841  not labelled status:ready
skip  T-842  not labelled status:ready
skip  T-843  not labelled status:ready
skip  T-846  blocked on T-845
skip  T-848  over the ticket cap (room for 8)
skip  T-861  blocked on T-857
skip  T-862  blocked on T-861, T-895
skip  T-863  blocked on T-861
skip  T-864  shares packages/core/src/db/schema/tables.ts with T-203
skip  T-865  blocked on T-857, T-864
skip  T-866  blocked on T-861
skip  T-870  blocked on T-707, T-946
skip  T-871  blocked on T-707
skip  T-872  shares packages/mcp/src/server.ts with T-203
skip  T-873  shares .claude/skills/ticket-writer/SKILL.md with PR #956
skip  T-897  blocked on T-896
skip  T-898  blocked on T-897, T-895
skip  T-952  shares packages/ci/src/pick-tickets.ts with PR #956
```

## Exit condition check

- Tests, typecheck, lint: above.
- A ticket with no plan is skipped and is what `--plan missing` lists; a changed listed file is marked and an unchanged one isn't; unknown history says unknown: `pick-tickets.test.ts`, "a ticket with no plan", "a plan older than a change to its files" and "a plan's age".
- At the ticket cap a `planner` launches and another agent doesn't; the spend cap, minute 85 and a full lane refuse it: `shift-limits.test.ts`, "new agent launches".
- `EXECUTOR_ROUTINE.md` is 112 lines and 9,520 bytes, within the tested 112 and 9,524. Neither limit moved.
- The trial (deferred): see "How to run the trial".

Searches before writing: `parseArgs` and `whyNot` for the option and skip, `inScope` for the list match, `commandLines` and `readFileAtRef` for git, `planPath` for the plan's path, `underCap` for the cap exception, `reviewer.md` and `quality-audit.md` for the new agent and command. No deepening helper exists (T-809 hasn't merged), so the picker fetches `--unshallow` itself.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Most of the time went into fitting the routine under its byte limit: the new rules needed about 400 bytes more than section 4 gave back, so other sentences in it are shorter now. No agent definition, command or routine step was exercised by running it.

**Retry log:** 1 retry, genuine_bug_caught_by_test (test fixtures: a private-ticket fixture kept its old path in the new default plan, and one test reused a ticket number with a claimed branch).

## Anything Alex must decide

Nothing to decide before merging.

Departures from the plan:

- The pick line `plan: none yet, write it before launching` is now `plan: none yet`, as a shift no longer writes plans.
- The changed-files diff runs with `--no-renames`, so a listed file that was moved is still named.
- `/plan-next` runs its worktree commands from the primary checkout, as `/ungate` calls it from a worktree of its own.
- `ungate`'s report step is now step 10, and the one reference to it moved with it.
- No implementation note: the reasoning is on the wiki page `Night-shift.md`.
- Sentences elsewhere in `EXECUTOR_ROUTINE.md` were shortened to fit. Worth reading that diff closely.

Worth knowing: without a plan a ticket's files are its Context files, so one `/plan-next` run plans only one of several tickets that read the same file, and none that shares one with an open PR.

### How to run the trial

After three shifts, compare them with the six before: cost not tied to a ticket, per ticket started (it was 1.21 USD-equivalent), planning gaps, and failed first reviews. Daytime planning isn't in the shift records, so count its cost beside them. To go back, set the night routine and `orchestrator.md` to Opus.

### After the merge

1. `/plan-next`, before the next shift. Without planned tickets a shift has nothing to start.
2. Alex changes the scheduled night routine's model to Sonnet. Only he can.
3. After three shifts, the comparison above.
