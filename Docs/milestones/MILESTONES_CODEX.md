# Codex alongside Claude Code

Alex opened this work on 2026-12-31. The first assignment for a supervised Codex session is to plan and implement its own setup. Claude Code remains the default for existing work and supplies the independent reviewer. These milestones concern how QuestLog is developed. They leave the product, its model providers and its MCP clients alone.

GitHub milestones track scope and completion. The ticket author's issue body, its GitHub dependencies and the plan on `develop` govern each change. See [Tickets and gates](../wiki/Tickets-and-gates.md) and [CI checks](../wiki/CI-checks.md). The earlier decisions are [G-020](../tickets/gated/resolved/G-020-pipeline-audit-and-improvement.md), [G-026](../tickets/gated/resolved/G-026-second-runner-parallel-execution-lane.md) and [G-028](../tickets/gated/resolved/G-028-automated-review-bots-second-opinion.md).

## M-CODEX-PILOT

[P1 · Supervised setup](https://github.com/AWM-Development/QuestLog/milestone/15)

A fresh local Codex session should be able to take one explicitly assigned ticket from plan to independently reviewed PR. The setup PRs themselves are the trial. Each must leave the Claude-only path usable without Codex installed. Retain Claude commands, hooks, model defaults, existing tickets, shift limits and the current approval and merge rules.

| Task | Outcome |
| --- | --- |
| M-CODEX-PILOT.1 | A documented way to start before any new skills exist |
| M-CODEX-PILOT.2 | An active branch or draft stays with its assigned session until handoff |
| M-CODEX-PILOT.3 | The human-list guard recognises Codex controls |
| M-CODEX-PILOT.4 | The review worktree loads trusted guidance for both agents |
| M-CODEX-PILOT.5 | Codex discovers the core workflows and uses existing path rules |
| M-CODEX-PILOT.6 | Two disposable local worktrees have independent test databases |
| M-CODEX-PILOT.7 | Interactive Codex enforces the existing merge and approval policies |
| M-CODEX-PILOT.8 | The setup PRs provide an assessment, remaining gaps and rollback steps |

### Running the pilot

Alex assigned the named P1 issues to Codex for supervised planning and implementation. The existing runner and model fields describe the Claude defaults while the pilot is interactive. The interactive-only banner keeps these issues out of autonomous selection. The first task documents this exception. Keep the [mandate](../AUTOPILOT_MANDATE.md) in force for the night shift, review, spending and approvals.

1. Fetch `origin/develop` and work in a new `tmp/worktrees/` worktree. Read [AGENTS.md](../../AGENTS.md), [the issue rules](../tickets/TICKET_SPEC.md#tickets-as-github-issues) and the [command guide](../tickets/COMMANDS.md). Check that this roadmap is on `develop` before using it as a plan input.
2. Check the trusted author, open state, milestone, priority, status, gates, dependencies, existing plans, branches, PRs and overlapping files for each named ticket. Plan only eligible work. Replace `status:ready` with `status:in-progress` when taking ownership, retain the other labels and read back the result. Resume only a verified own claim. Work between shifts until the recovery change has landed. The banner prevents new picks but does not itself reserve a draft.
3. Follow [plan-next](../../.claude/commands/plan-next.md) and the [planner brief](../../.claude/agents/planner.md) as Markdown where no native command exists. Use the dry run for diagnostics. An interactive-only skip is expected. For these explicitly assigned tickets use the manual planner job against the verified issue and base commit. Investigate any other skip. Never change the picker or remove a banner to obtain a pick.
4. Keep plans in a separate `tickets/plans-*` PR. Include the checked SHA, reuse map, tests and all files in scope. Route the PR to the established independent Claude reviewer. Wait for the plan to reach `origin/develop` and recheck its freshness. Repeat for newly unblocked tickets. A change to scope needs its own approved plan update.
5. Follow the [implementer brief](../../.claude/agents/implementer.md) and [TDD loop](../../.claude/skills/tdd-loop/SKILL.md). Use one ticket branch, worktree and PR into `develop` at a time. Use `scripts/provision-lane-db.sh` in the ticket worktree. Keep scratch files ticket-specific. Check the issue number in the PR's `Closes` line. Record actual checks, compatibility evidence and any missing verification in the [report](../tickets/REPORT_TEMPLATE.md).
6. Hand off the exact head to the independent reviewer. Follow [Review and merging](../wiki/Review-and-merging.md) and leave listed PRs for Alex. Never self-approve, apply `alex-approved`, merge as implementer or change a live schedule. Respect the iteration cap and [Blocked Protocol](../tickets/BLOCKED_TEMPLATE.md). If waiting on review, preserve the branch and record the PR, head SHA, remaining work and next command.

The assessment must distinguish what ran in both clients from simulated checks. A missing hook, unresolved ownership question or failed isolation check is a reason to withhold the affected operation and report the gap.

## M-CODEX-WORKFLOW

[P2 · Shared daytime work](https://github.com/AWM-Development/QuestLog/milestone/16)

The pilot report comes first. The goal is to make deliberate assignment possible without requiring existing tickets to change. Reuse the issue queue, checks and commands. Compare matched work before deciding whether unattended use is justified.

| Task | Outcome |
| --- | --- |
| M-CODEX-WORKFLOW.1 | Runner-aware selection with compatible defaults |
| M-CODEX-WORKFLOW.2 | A single owner across claims, handoffs and recovery |
| M-CODEX-WORKFLOW.3 | Ticket writing and plan checks in either client |
| M-CODEX-WORKFLOW.4 | Shared daytime queue and gate commands |
| M-CODEX-WORKFLOW.5 | A disposable rehearsal of parallel work |
| M-CODEX-WORKFLOW.6 | A comparison with matched Claude tickets, including missing evidence |

## M-CODEX-AUTOMATION

[P2 · Future unattended work](https://github.com/AWM-Development/QuestLog/milestone/17) waits on [G-1057](https://github.com/AWM-Development/QuestLog/issues/1057) and the comparison. Only `/ungate` with Alex can resolve the decision. These tickets authorise no new schedule, spending, reviewer or merge rights. Keep a single coordinator, aggregate limits and a tested return to Claude alone.

| Task | Outcome |
| --- | --- |
| M-CODEX-AUTOMATION.1 | Codex usage through the adapter preserved by [the revised cleanup scope](https://github.com/AWM-Development/QuestLog/issues/1033) |
| M-CODEX-AUTOMATION.2 | Enforceable shared time, spend, lane and ticket limits |
| M-CODEX-AUTOMATION.3 | Environment and database preflight |
| M-CODEX-AUTOMATION.4 | One bounded implementation with a resumable draft |
| M-CODEX-AUTOMATION.5 | Opt-in coordination and shutdown |
| M-CODEX-AUTOMATION.6 | Tested independent review and merge handoff |
| M-CODEX-AUTOMATION.7 | Compatible shift records, morning facts and recovery |
| M-CODEX-AUTOMATION.8 | Audit and maintenance previews |
| M-CODEX-AUTOMATION.9 | A controlled rehearsal and evidence for a separate rollout decision |
