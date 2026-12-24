# T-202 — join_party / leave_party / list_party MCP tools

Milestone ref: M-ROSTER (`Docs/milestones/MILESTONES_V1_7_MCP.md`)

Complexity tier: M

Strategy-gate flag: yes

Priority: P2

Blocked on: T-201 — must be merged into develop first

Branch: feat/m-roster/t-202-party-membership-mcp-tools

Context files (load ONLY these):
  - packages/core/src/services/party.service.ts (post-`T-201`: `join`, `leave`, `list`, `history`)
  - packages/mcp/src/tools/add-item.ts (direct-write tool precedent)
  - packages/mcp/src/tools/archive-entity.ts, packages/mcp/src/tools/confirm-archive-entity.ts (preview/confirm pair precedent)
  - packages/mcp/src/tools/list-inventory.ts (read tool precedent)
  - packages/shared/src/validators/inventory.ts, packages/shared/src/validators/index.ts (new-domain validator file + barrel export)
  - packages/mcp/src/server.ts, packages/mcp/src/content/tool-descriptions.ts, packages/mcp/src/content/tool-descriptions.test.ts
  - packages/mcp/src/content/onboarding-instructions.ts, packages/mcp/src/content/onboarding-instructions.test.ts
  - packages/mcp/src/tools/campaign-scoping.test.ts
  - .claude/rules/mcp.md

## Relevant background

excerpted from `Docs/tickets/gated/resolved/G-044-party-roster-concept.md`
§ Resolution, as of 2026-12-24

Joining only inserts a row, so it is a direct write. Leaving changes an
existing row, so under `G-001` it needs a preview/confirm pair. These tools
are not in the quick-action class: membership is campaign history, and no
decision has been made to exempt it.

Mockup: none

Runner: claude-code

Model: sonnet

Scope:

  - **`join_party`** (direct write). Input: `campaignId`, `entityId`,
    `joinedOn?` (`YYYY-MM-DD`). Calls `partyService.join`.
  - **`leave_party` / `confirm_leave_party`** (preview/confirm via
    `write_requests`). `leave_party` input: `campaignId`, `entityId`,
    `leftOn?`, `leftReason?` (max 200 characters). The preview resolves a
    defaulted `leftOn` to a concrete date and stores it in the payload, so a
    later confirm applies the date the DM saw. It returns the PC's name plus
    `before`/`after`, and fails with the same errors `leave` would instead of
    issuing a token that cannot be confirmed. `confirm_leave_party` input:
    `token`; it calls `partyService.leave` inside the confirm transaction.
  - **`list_party`** (read). Input: `campaignId`, plus at most one of
    `asOfDate` (`YYYY-MM-DD`), `sessionNumber`, or `entityId`; supplying more
    than one is a validation error. With `entityId` it returns that PC's full
    stint history, otherwise the party (current, or as of that day/session).
  - **Validators**: new `packages/shared/src/validators/party.ts`, exported
    from the barrel.
  - **Descriptions and onboarding prose** for all four tools. `leave_party`'s
    description must tell the model to summarize the change before confirming.
    `create_entity`'s description gains one sentence: after creating a `pc`,
    offer to add them with `join_party`, since creation does not do it.

Out of scope: Surfacing the party in `prep_brief` or `get_entity`. Detecting
  joins or departures from `log_session` text. Accepting a session number as
  the join or leave date. Editing or deleting past stints. Any schema or
  `party.service.ts` behavior change.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `join_party` test: a `pc` appears in `list_party` afterwards and no
    `write_requests` row is written
  - `leave_party` test: the preview changes nothing; confirming closes the
    stint with the previewed date and reason; a PC with no open stint returns
    a structured error and no token
  - `list_party` test: with a PC who left on session 2's date, `sessionNumber:
    2` includes them and `sessionNumber: 3` does not; `entityId` returns both
    stints of a PC who left and rejoined; passing two selectors is rejected
  - `campaign-scoping.test.ts` passes unmodified; onboarding, tool-description
    and validator-barrel drift tests pass with all four tools registered

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_7_MCP.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.
