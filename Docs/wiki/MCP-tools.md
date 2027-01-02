# MCP tools

The tools in `packages/mcp` are how a model works with a campaign. `createMcpServer` builds the server, and both transports use it: the local stdio app and the `/mcp` address of the API. Each tool is one file that validates its input, calls a service in `packages/core` and shapes the answer. A new tool is one new file plus one line in `server.ts`. The [MCP rules](https://github.com/AWM-Development/QuestLog/blob/develop/.claude/rules/mcp.md) hold the conventions for writing one.

## Descriptions and onboarding

A tool description is instruction to the calling model. The descriptions live together in `content/tool-descriptions.ts`, because they are short and grepping one file finds any of them (`T-064`). The longer onboarding text has its own file and is used twice: as the server's `instructions` and as the answer of the `help` tool, which also gives the version. A test checks that the text names the registered tools.

Three rules apply (`T-101`, `G-012`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-012-v1-3-interaction-philosophy-and-mcp-polish-milestone.md)):

- A tool with a `confirm_*` partner tells the model to summarize the change to the user before confirming.
- A tool that starts background work tells the model to check its status and say how it goes.
- Errors are explained in plain words with a next step. This rule is stated once, in the onboarding text.

## Input schemas must be plain objects

The MCP SDK publishes properties only for a plain Zod object. A schema with `.refine()`, `.transform()` or a union is still checked on each call, but is published with no properties, so the model sees no arguments (`T-240`).

A tool with a rule across several fields therefore publishes a `<Name>Fields` object and calls `parseToolInput(<Name>Input, input)` inside `withToolErrors`, before any service call. A wrong type or a missing required field is reported first, and the cross-field rules are not reached then. `encounter` publishes the fields of both its actions, so a wrong type on a field the chosen action doesn't use is rejected.

The schema comes from `@questlog/shared`, whose validator barrel needs each name listed: see [Backend packages](Backend-packages) (`T-152`).

## Preview and confirm, or one call

`G-001` decides by what a call does to data that already exists ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-001-write-tool-preview-confirm-scope.md)). Creating a new row, or appending a note, is usually written at once. Some creations are staged first: `generate_encounter` previews an encounter and its new monsters for `confirm_generate_encounter`, and the entities `ingest_text` finds wait for `confirm_ingest_entities` (the source itself is written at once). Changing or removing a record takes a preview, which returns a token and writes nothing to the campaign, and a `confirm_*` call that applies it in a transaction.

A token lasts 15 minutes, works once, and only for the confirm tool that matches the preview. Another confirm tool is refused with a message naming the right one, and never claims the token (`T-231`). So a new pair must keep the `x` and `confirm_x` naming. If applying fails, the token can be used again.

The exception is the quick-action class (`G-023`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-023-inventory-management-design.md)): in-session utility that is not lore, written at once with no write record, even when it changes a row. It covers inventory and wealth, choosing a campaign's stat block template, and the item template library. A tool joins it only by a deliberate decision. `archive_entity` and `unarchive_entity` use preview and confirm like `update_entity`.

## Campaign scoping

An id passed in by a model is untrusted. A service method that a tool reaches with such an id takes `campaignId` and filters by it. A variant that looks up by id alone ends in `Unscoped`, for trusted internal callers, and a test fails if a tool file calls one (`T-068`). That test only finds the suffix. A second check in the same file asks that a tool which takes a record id as input takes a campaign id too. It sees inputs, not queries, so review still has to read the service.

## Error results

`withToolErrors` turns a missing record, a validation failure and an ambiguous name into an error result with `{ error: { code, message } }`: `NOT_FOUND`, `VALIDATION_ERROR` or `AMBIGUOUS_ENTITY`, the last with the candidates (`T-183`). Other errors are thrown on.

## Answers shared with the website

`get_entity` and the website's entity page both read from `entityDetailService` in `packages/core`, so they give the same entity, carried items, linked entity and children (`T-880`). Only the rendered `statBlock` text is the tool's own, because the website draws stats from the fields. A name that fits entities under different parents is a normal answer on the web, listing the candidates so the page can ask which one, but the `AMBIGUOUS_ENTITY` error for a tool.

## Contract snapshot

`packages/mcp/src/contract/tools.snapshot.json` records the tools and schemas that are served, and tests compare it with what each transport returns (`T-211`). After an intended change, run `pnpm --filter @questlog/mcp contract:update`.

The test only says that the two differ. Whether a change breaks a client is judged by the guard that lists what needs Alex's approval, which compares the snapshot before and after a pull request. So a regenerated snapshot passes the tests and may still wait for approval. The comparison is in `packages/ci`, so weakening it needs approval too, and it fails on a schema keyword it has no rule for. The smoke scripts take their list of expected tools from the snapshot.

## Test card

`show_test_card` shows a made-up monster, to check that a client displays MCP Apps cards. It exists only when the server is started with the test card option, which the dev server's settings turn on (`T-771`). The page is built from the `ext-apps` library inlined as text, and fails loudly if a newer library build ends differently. That library is a dependency of `apps/server` too, because it is found by name at run time. The cards planned after it are on [Encounters and items](Encounters-and-items).
