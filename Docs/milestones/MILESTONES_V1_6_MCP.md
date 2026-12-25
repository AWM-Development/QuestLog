# QuestLog — v1.6 Milestones (Pipeline Robustness)

**Open work:** [the v1.6 milestone on GitHub](https://github.com/AWM-Development/QuestLog/milestone/8). The items below without a checkbox are open there; this file keeps the reasoning (G-059).

**Location:** `Docs/milestones/MILESTONES_V1_6_MCP.md`
**Status:** Placeholder, same convention as `v1.5` — three of the four milestones below are still fully gated; `M-ROBUST.1` has a real ticket (`T-153`) as of `G-026`'s resolution. Not yet a task source `CLAUDE.md` points to; gets added there once at least one milestone below has real tasks (mirrors `MILESTONES_V1_5_MCP.md`'s own Status line). Scoped entirely to the pipeline itself (how tickets get built), not to QuestLog the product. `v1.5` was already reserved for `G-022`/`G-023` (MCP app polish, inventory management) before this doc was opened, so this work takes the next free slot rather than colliding with it.
**Created:** 2026-08-02, opened directly by `G-020`'s Q4 follow-through (`Docs/tickets/gated/resolved/G-020-pipeline-audit-and-improvement.md` § Resolution) rather than resolving a single gate the way v1.4 opened from `G-012` — `G-020` deliberately left Q4's five candidates un-ticketed and un-scoped, logging them as roadmap; this doc is the home for what happens once each is actually decided.

## Why v1.6 exists

`G-020` (the pipeline audit gate) resolved Q1 (portability) and Q2 (CI-enforced invariants) directly into `M-PIPELINE` (`Docs/milestones/MILESTONES_V1_1_MCP.md`, M-PIPELINE.8–19) since both were already answerable. Q4 — which adjacent surfaces earn a milestone of their own — was answered differently: all five candidates (second runner lane, Slack, external tracker, review bots, CI-event triggers) were logged as roadmap rather than picked from, per Alex's explicit call to keep the option open without prematurely narrowing. None of the five had a knowable Scope yet, so none could be ticketed directly — each first needs its own 🧠 decision, filed here as `G-026`–`G-029` (Slack and the external tracker grouped under one gate, `G-027`, since both are "visibility surface" decisions with a similar push/mirror shape).

This doc exists so those four gates' eventual resolutions have a milestone to land in, rather than each spawning its own successor doc the way `G-012` → v1.4 did. `M-PIPELINE` itself stays the home for pipeline work that's already scoped and shippable (its own backlog from `G-020` Q1/Q2, plus whatever else surfaces the same way M-PIPELINE.6/.7 did — found during a morning review, not planned). v1.6 is specifically the *not-yet-scoped* pipeline-robustness surface.

**Open gates:**
- `G-026` — resolved (`Docs/tickets/gated/resolved/G-026-second-runner-parallel-execution-lane.md`); drafted `T-153`.
- `G-027` — resolved (`Docs/tickets/gated/resolved/G-027-external-visibility-surfaces-slack-tracker.md`); neither surface built, M-ROBUST.2 closed WON'T FIX.
- `G-029` — resolved (`Docs/tickets/gated/resolved/G-029-ci-event-driven-triggers.md`); no event-driven triggers, M-ROBUST.4 closed WON'T FIX.
- `G-028` — resolved (`Docs/tickets/gated/resolved/G-028-automated-review-bots-second-opinion.md`); no second reviewer, M-ROBUST.3 closed WON'T FIX.

---

## Milestone M-ROBUST: Pipeline Robustness — Runner Fan-out, External Visibility, Review Automation

**Goal:** decide and, once decided, build the four Q4 candidates `G-020` logged but didn't ticket — each currently blocked on its own gate, not on code.

**Context:** No PRD section covers this — entirely pipeline-internal scope, same as `M-PIPELINE`/`M-AUDIT`/`M-OBS` before it. See `G-020`'s Resolution for the full research and rationale behind treating these as roadmap rather than immediate scope.

### Tasks

- [x] **M-ROBUST.1 — Second runner as a parallel execution lane — SUPERSEDED** (was T-153, archived)
  Superseded 2026-10-17 by Alex: the Devin lane (`G-026`) is replaced by parallel Claude Code executor fires, which reuse `T-069`'s claim-push mutex with no new vendor or cost adapter. See `M-AUTOPILOT.3` (T-194). `Docs/tickets/archive/T-153-second-runner-devin-cloud-lane.md` is kept as a point-in-time record.

- [x] **M-ROBUST.2 — External visibility surfaces: Slack delivery + ticket-tracker mirror — WON'T FIX** (resolved via `G-027`)
  Resolved 2026-08-22: neither surface built. (a) Slack delivery of `/lineup`/blocked-run/`/ungate` — declined; no Slack app/bot token installed anywhere and Alex judged the provisioning cost not worth it for a solo-dev pipeline. (b) External tracker mirror (Linear/Jira) — declined; would add a second surface to keep in sync for no clear gap over `Docs/tickets/` as sole canonical source. See `Docs/tickets/gated/resolved/G-027-external-visibility-surfaces-slack-tracker.md` § Resolution.

- [x] **M-ROBUST.3 — Automated review bots as a second opinion — WON'T FIX** (resolved via `G-028`)
  Resolved 2026-08-10: no second reviewer. `T-114`'s red-check CI job now covers the mechanical invariant a second opinion would otherwise have caught; a second reviewer (hosted bot or subagent, advisory or gating) was judged added cost without a clear remaining gap for a solo-dev pipeline. See `Docs/tickets/gated/resolved/G-028-automated-review-bots-second-opinion.md` § Resolution.

- [x] **M-ROBUST.4 — CI-event-driven triggers — WON'T FIX** (resolved via `G-029`)
  Resolved 2026-08-10: no event-driven triggers, neither sub-case. (a) An immediate post-merge promotion-sweep re-run was judged not worth building — a backlog ticket sitting one night longer before promotion costs nothing real, so the nightly cron already covers it. (b) Auto-opening a fix session on CI red was declined as the higher-risk case the gate itself flagged — committing unattended agent work to a signal (CI red) that can itself be flaky; Alex reviews `develop` CI failures by hand instead. See `Docs/tickets/gated/resolved/G-029-ci-event-driven-triggers.md` § Resolution.

### Ordering constraint

No task here depends on another — each is gated independently and can resolve in any order. `M-ROBUST.3` has a soft sequencing preference (after `T-114`, per its gate's Notes) but isn't hard-blocked on it; `/ungate` can still resolve `G-028` earlier and simply scope `M-ROBUST.3`'s eventual ticket(s) to land after `T-114` merges. None of these four are auto-promoted or picked up by the nightly executor — each stays in `gated/` until `/ungate` resolves it, same as any other 🧠 gate.

---

## Milestone M-AUTOPILOT: Unattended Pipeline Autopilot

**Goal:** get development agents working through milestone tickets with minimal human relay — safe environment, hard spend limits, parallel fires, self-driving PRs, narrow auto-merge, automated ticketing — without loosening the human gates (🧠 decisions, P0 priority, `/ungate`).

**Context:** Opened 2026-10-17 in an interactive planning session with Alex, reacting to Claude Desktop/Code advances. Decisions made in that session: (1) auto-merge approved for XS/D PRs only; (2) daily spend cap of ~10% of the weekly Claude limit and never exceeding the session limit, enforced via a configurable USD/day proxy (`T-193`) because the limit is not programmatically readable; (3) `G-029(b)` reopened for the executor's own PR only (`T-196`); (4) the Devin lane (`G-026`/`T-153`) is replaced by parallel Claude fires (`T-194`); (5) automated ticketing may draft P2/P1 but never P0 (`T-199`). The nightly cloud routine has been paused since `G-035` (environment caching not working); `T-192` gates everything else, and the trigger stays paused until Alex runs its re-test and re-enables it.

**Extended 2026-12-24 by Alex:** `Docs/AUTOPILOT_MANDATE.md` now governs this milestone and wins where they conflict.

### Tasks

- [x] **M-AUTOPILOT.1 — Cloud executor environment preflight, timing, caching re-test procedure** (T-192)
- [x] **M-AUTOPILOT.2 — Executor usage budget guard (daily USD cap, session-limit stop)** (T-193)
- [x] ~~**M-AUTOPILOT.3 — Multi-fire schedule + Context-file overlap rule**~~ (T-194, archived 2026-12-24: replaced by T-220)
- [x] ~~**M-AUTOPILOT.4 — `/drain` continuous executor loop**~~ (T-195, archived 2026-12-24: replaced by T-220)
- [x] ~~**M-AUTOPILOT.5 — Executor self-drives its own PR**~~ (T-196, archived 2026-12-24: replaced by T-218)
- [x] ~~**M-AUTOPILOT.6 — Auto-merge for XS/D low-risk PRs**~~ (T-197, archived 2026-12-24: replaced by T-209, T-218)
- [x] ~~**M-AUTOPILOT.7 — Multi-PR morning-review digest**~~ (T-198, archived 2026-12-24: replaced by T-221)
- [x] ~~**M-AUTOPILOT.8 — Scheduled automated ticketing pass**~~ (T-199, archived 2026-12-24: replaced by T-220)
- [x] **M-AUTOPILOT.9 — Cloud environment setup script, timed** (T-225)
- [x] **M-AUTOPILOT.10 — Replace `gh pr` with REST calls in the pipeline** (T-204)
- [x] **M-AUTOPILOT.11 — Separate test databases for each lane and package** (T-205)
- [x] **M-AUTOPILOT.12 — Playwright harness with screenshots and accessibility checks** (T-206)
- **M-AUTOPILOT.13 — Prove merging, commenting, email and built-in commands work unattended** ([T-207](https://github.com/AWM-Development/QuestLog/issues/606))
- [x] **M-AUTOPILOT.14 — Hooks that enforce the shift's time limits** (T-208)
- [x] **M-AUTOPILOT.15 — Enforce Alex's must-approve list in CI** (T-209)
- [x] **M-AUTOPILOT.16 — Run CI guards from develop's copy** (T-210)
- [x] **M-AUTOPILOT.17 — MCP contract test for stdio and HTTP** (T-211)
- [x] **M-AUTOPILOT.18 — One changelog and one notes file per ticket** (T-212)
- [x] **M-AUTOPILOT.19 — Stop the ledger pushing to develop with [skip ci]** (T-213)
- [x] **M-AUTOPILOT.20 — Fix the MCP end-to-end test's upload call** (T-215)
- [x] **M-AUTOPILOT.21 — PATTERNS.md: what to copy for each kind of change** (T-216)
- [x] **M-AUTOPILOT.22 — Duplicate-code and import-boundary checks** (T-217)
- [x] **M-AUTOPILOT.23 — REVIEW.md, a slimmer reviewer, and the fix and merge loop** (T-218)
- [x] **M-AUTOPILOT.24 — Ticket plan format, Haiku option and one-page strategy docs** (T-219)
- [x] **M-AUTOPILOT.25 — Orchestrator routine and agents** (T-220)
- [x] **M-AUTOPILOT.26 — Shift record and emailed morning report** (T-221)
- [x] **M-AUTOPILOT.27 — The health check says which commit is running** (T-228)
- [x] **M-AUTOPILOT.28 — Agents merge only through the merge script** (T-229)
- **M-AUTOPILOT.29 — Clean up the known drift in PATTERNS.md** ([T-232](https://github.com/AWM-Development/QuestLog/issues/630))
- [x] **M-AUTOPILOT.30 — Read tickets and gates from GitHub issues over REST** (T-246)
- [x] **M-AUTOPILOT.31 — Import tickets, gates and history into GitHub issues** (T-247)
- [x] **M-AUTOPILOT.32 — The shift picker reads issues and committed plans** (T-248)
- [x] **M-AUTOPILOT.33 — CI guards judge PRs by committed plan files** (T-249)
- [x] **M-AUTOPILOT.34 — Morning report and shift record read issues** (T-250)
- [x] **M-AUTOPILOT.35 — Dashboard board reads issues** (T-251)
- [x] **M-AUTOPILOT.36 — Specs, commands and agent instructions use issues** (T-252)
- [x] **M-AUTOPILOT.37 — Switch the ticket source to GitHub** (T-253)
- **M-AUTOPILOT.38 — CI starts the built server** ([T-257](https://github.com/AWM-Development/QuestLog/issues/655))
- [x] **M-AUTOPILOT.39 — Leftovers before the ticket switch** (T-258)
- **M-AUTOPILOT.40 — CI warns when a feature branch names no ticket** ([T-260](https://github.com/AWM-Development/QuestLog/issues/658))
- **M-AUTOPILOT.41 — Every failed read in a shift says what went wrong** ([T-261](https://github.com/AWM-Development/QuestLog/issues/659))

### Ordering constraint

Follow the build order in `Docs/AUTOPILOT_MANDATE.md` section 12. Each ticket's `Blocked on:` line carries its exact dependencies.

---

## Milestone M-WEB: Website Foundations

**Goal:** Alex can open the website, sign in and use it. Decided in `G-058` (2026-12-24). Page design follows step 0 of `Docs/AUTOPILOT_MANDATE.md` section 12 and is not ticketed here.

### Tasks

- [x] **M-WEB.1 — Website sessions: sign in, sign out, stay signed in for 30 days** (T-223)
- **M-WEB.2 — Sign-in page, and the website served from the API's address** ([T-224](https://github.com/AWM-Development/QuestLog/issues/622))
- [x] **M-WEB.3 — Sources page: readable text and accessible status** (T-230)
- [x] **M-WEB.4 — Readable text on every web screen** (T-242)
- **M-WEB.5 — CI runs the UI tests and keeps the screenshots** ([T-245](https://github.com/AWM-Development/QuestLog/issues/643))
