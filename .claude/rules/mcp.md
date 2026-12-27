---
paths:
  - "apps/mcp-stdio/**"
  - "packages/mcp/**"
---

<!-- Mirrored to .cursor/rules/mcp.mdc — edit here first, then copy the body (not frontmatter) over. Do not edit the .mdc directly. -->

# MCP server conventions (`packages/mcp`, `apps/mcp-stdio`)

`packages/mcp` is a sibling package, not a rewrite: it imports and calls existing `packages/core` services directly (context assembly, search, entity, session services) rather than re-implementing business logic or going through HTTP/tRPC. Add a new service method if a tool needs one `packages/core` doesn't expose yet — don't inline query/business logic into a tool handler. `apps/mcp-stdio` is the thin stdio-transport binary that wires `packages/mcp`'s `createMcpServer` up to a real client.

## Tool definition shape

Each tool is a thin adapter: Zod-validate the MCP input, call the service, shape the service's return into the tool's response schema. Same thin-adapter discipline as tRPC routers (`.claude/rules/backend.md`) — if you're writing more than a few lines of logic in a tool handler, that logic belongs in a service.

## File organization

One file per tool under `packages/mcp/src/tools/`, each exporting a `register<ToolName>(server, deps)` function that calls `server.registerTool(...)` with the tool's name, description, and `inputSchema`. `packages/mcp/src/server.ts` only constructs the `McpServer` and calls each `register*` function — adding a tool is one new file under `tools/` plus one line in `server.ts`, never a new inline block there.

A tool's `description` text lives in `content/tool-descriptions.ts` as an exported `UPPER_SNAKE_CASE` constant, not inlined as a string literal in its `register*` function — the `register<ToolName>(server, deps)` shape and one-file-per-tool rule above are otherwise unchanged.

Shared dependencies (`db`, `fetchFn`, etc.) are typed once as `ToolDeps` in `packages/mcp/src/tools/types.ts` and destructured per tool file — don't redeclare the shape per file.

Wrap any handler whose underlying service can throw a typed error (e.g. `NotFoundError`) in `withToolErrors` (`packages/mcp/src/tools/errors.ts`) rather than hand-rolling a `try/catch`. It's safe to apply even to handlers that don't currently throw — it's a no-op that keeps every tool file the same shape and costs nothing if that changes later.

## Read tools (`query_lore`, `get_entity`, `list_entities`, `prep_brief`)

Straightforward call-through: validate input, call the service, return. No write-back concerns.

## Write tools — preview/confirm/audit applies to mutations of existing data, not additive-only writes

The trigger for preview/confirm is **mutating a record that already exists** (updating, appending to, or deleting something), not "this tool performs a write" in general. This is transport-independent — the same rule applies whether the tool is reached locally over stdio or remotely over the M-REMOTE.3 HTTP transport. A tool that only ever inserts a brand-new row (a new source, a new entity, a new standalone note) is a direct write: no preview/confirm pair, no token round-trip. See G-001 (`Docs/tickets/gated/resolved/G-001-write-tool-preview-confirm-scope.md`) for the full resolution rationale.

`log_session` is the motivating example, not the boundary of the rule: it writes to `sessions`, links entities, chunks + embeds content into pgvector, and runs a consolidation step that appends to *existing* entity records — genuine mutation of prior state. Because of that, it follows a strict three-step pattern:

1. **Preview** — given proposed session content, return what *would* be written (new/updated entities, the session record, any consolidation changes) without persisting anything.
2. **Confirm** — a separate call, given the previewed change-set (or its id), performs the actual writes inside a transaction.
3. **Audit** — every confirmed write is attributable: which session produced it, what changed, when. Don't silently mutate entity state without a traceable link back to the session that caused it.

Never persist a mutating write from a single call. If a ticket's exit condition doesn't distinguish preview from confirm for a tool that mutates existing data, that's a spec gap — flag it rather than collapsing the two steps for convenience. A tool that's genuinely additive-only doesn't need this pattern at all; don't add a preview/confirm pair to a create-only tool just to match `log_session`'s shape.

## Quick-action tools (no preview/confirm, no audit trail)

A second, deliberately named exception class alongside "additive-only write" above — distinct from `G-001`'s additive-vs-mutating rule, not a special case of it. `G-001` decides whether a *mutation* needs preview/confirm; this class skips preview/confirm (and any `write_requests` row, even an auto-confirmed one) entirely, for both additive and mutating operations, because the tool is built for fast in-session DM utility rather than lore-consistency tracking (`G-023`'s resolution). The four inventory tools (`add_item`, `transfer_item`, `adjust_wealth`, `list_inventory`'s writes — T-143) are its first members: `transfer_item` reassigns an existing item's `ownerEntityId` and `adjust_wealth` mutates an existing `campaign_wealth` row, both of which `G-001` alone would put through preview/confirm — this class is the explicit, named carve-out for that. `set_campaign_stat_block_template` (T-176) is the other member: it flips one FK on an existing `campaigns` row, and picking which template a campaign uses is in-session DM configuration, not lore/canon tracking. `create_item_template` and `list_item_templates` (T-185) are members because authoring and browsing the item catalog is DM utility content, not lore/canon tracking.

Membership in this class is a deliberate per-tool decision, not a default for anything that "feels fast" — a future tool only belongs here if it shares inventory's rationale (in-session utility, not lore/canon tracking) and that call has actually been made (via `G-023`-style resolution or direct instruction), never inferred from a ticket's own convenience. Existing tools (`create_entity`, `append_entity_note`) are not retrofitted into this class by its introduction — they stay under the additive-only rule above on their own terms. A future tool that wants to join this class should point back to this section rather than re-litigating the "no audit trail" tradeoff from scratch.

## Agent-interaction philosophy (T-100, `G-012`)

A tool description is instructions to the calling model, not just documentation of the tool's shape — these three rules govern what every write/async tool description must tell the model to do, not just what the tool does:

1. **Confirmation narration** — any tool description for a tool with a paired `confirm_*` tool must instruct the model to summarize the proposed change to the user in plain language before calling confirm, not just chain the two calls silently.
2. **Proactive status-checking** — any tool description for a tool that starts async background work must instruct the model to proactively poll the relevant status tool and narrate progress to the user (the pattern `ingest_text`'s description already sets for `get_source_status` is the standing rule, not a one-off).
3. **Error tone** — the model must translate a tool's `{ error: { code, message } }` result into a plain, non-alarming explanation with a suggested next step, rather than relaying raw JSON. This one lives once in `ONBOARDING_INSTRUCTIONS` (`packages/mcp/src/content/onboarding-instructions.ts`), not repeated per tool description, since it applies uniformly to every tool's error shape.

## Error shape

Tool errors return a structured result the MCP client can render (not a thrown exception that kills the connection): at minimum `{ error: { code, message } }`. Reuse the typed errors from `packages/core/src/lib/errors.ts` where the underlying service already throws one — map them the same way `withErrorHandling` does for tRPC, don't invent a parallel error taxonomy.

## Campaign-scoped ID lookups (T-068)

Any `packages/core` service method reachable from an MCP tool handler with untrusted external IDs must take `campaignId` as a mandatory parameter (matching `entityService.getById`) or otherwise scope its own lookup — never look up by bare id alone. If a service also needs an unscoped variant for trusted-internal (tRPC / other-service) callers, suffix that variant's name with `Unscoped` (e.g. `sourceService.getByIdUnscoped`). `packages/mcp/src/tools/*.ts` must never call an `Unscoped` method directly — enforced by `packages/mcp/src/tools/campaign-scoping.test.ts`, not just this convention.
