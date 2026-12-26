# T-176 — stat_block_templates table + template CRUD + campaign selection

**Outcome:** shipped
**Branch:** feat/m-statblock/t-176-stat-block-templates-crud
**Diff:** code and migration: 21 files changed, 2553 insertions(+), 1 deletion(-), plus this report and a changelog entry
**Complexity tier:** M
**Strategy-gate flag:** yes (decided in G-036)

## What shipped

A DM can save stat-block templates to a library shared by all campaigns, list them, and pick the one a campaign uses or clear the choice.

## Test evidence

Red, before the code: the service test failed to load (`Cannot find module './stat-block-template.service.js'`), and the tool test gave `Tests 3 failed (3)`.

Green, the new tests and the guard tests the exit condition names (`--reporter=verbose`):

```
 ✓ src/tools/stat-block-templates.test.ts > stat block template tools > creates and lists templates without returning html 53ms
 ✓ src/tools/stat-block-templates.test.ts > stat block template tools > sets and clears a campaign's template 18ms
 ✓ src/tools/stat-block-templates.test.ts > stat block template tools > returns NOT_FOUND for an unknown template or campaign 13ms
 ✓ src/contract/contract.test.ts > MCP contract snapshot > matches the tool list the server serves 15ms
 ✓ src/contract/contract.test.ts > serializeContract > sorts tools and keys and keeps only the contract fields 1ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > update_entity instructs summarizing the change to the user before confirming 1ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > log_session instructs summarizing the change to the user before confirming 1ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > correct_lore instructs summarizing the change to the user before confirming 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > preview/confirm mechanics language survives the narration additions 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > confirm-side descriptions still describe what they apply 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions narrate-before-confirm language (T-101) > ingest_text (async background work) still instructs proactive status-checking 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > CREATE_CAMPAIGN_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > CREATE_ENTITY_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > APPEND_ENTITY_NOTE_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > ADD_ITEM_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > TRANSFER_ITEM_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Direct-write label placement (T-139) > ADJUST_WEALTH_DESCRIPTION places 'Direct write —' immediately after the first sentence 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > QUERY_LORE_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > PREP_BRIEF_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > LIST_CAMPAIGNS_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CREATE_CAMPAIGN_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > LIST_ENTITIES_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > GET_ENTITY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CREATE_ENTITY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > APPEND_ENTITY_NOTE_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_UPDATE_ENTITY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_ARCHIVE_ENTITY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_UNARCHIVE_ENTITY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_LOG_SESSION_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > INGEST_TEXT_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_INGEST_ENTITIES_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > GET_SOURCE_STATUS_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CONFIRM_CORRECT_LORE_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > HELP_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > ADD_ITEM_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > TRANSFER_ITEM_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > ADJUST_WEALTH_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > LIST_INVENTORY_DESCRIPTION ends with a Returns clause naming the returned shape 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > UPDATE_ENTITY_DESCRIPTION is preview-only and exempt from the Returns-clause convention 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > ARCHIVE_ENTITY_DESCRIPTION is preview-only and exempt from the Returns-clause convention 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > UNARCHIVE_ENTITY_DESCRIPTION is preview-only and exempt from the Returns-clause convention 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > LOG_SESSION_DESCRIPTION is preview-only and exempt from the Returns-clause convention 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions Returns-clause presence (T-139) > CORRECT_LORE_DESCRIPTION is preview-only and exempt from the Returns-clause convention 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions sub-entity language (T-184) > get_entity tells the model to ask the user on AMBIGUOUS_ENTITY 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions sub-entity language (T-184) > create_entity documents parentEntityId 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions sub-entity language (T-184) > get_entity documents parentEntityId 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions sub-entity language (T-184) > list_entities documents parentEntityId 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions re-parenting language (T-189) > update_entity documents moving, detaching and what happens to children 0ms
 ✓ src/content/tool-descriptions.test.ts > tool-descriptions match-quality language (T-188) > get_entity tells the model a fuzzy match is only a suggestion 0ms
 ✓ src/tools/campaign-scoping.test.ts > campaign-scoped MCP tool lookups (T-068) > matcher catches a literal Unscoped call (guard is not theater) 1ms
 ✓ src/tools/campaign-scoping.test.ts > campaign-scoped MCP tool lookups (T-068) > matcher does not flag scoped lookups 0ms
 ✓ src/tools/campaign-scoping.test.ts > campaign-scoped MCP tool lookups (T-068) > no packages/mcp/src/tools/*.ts file calls an Unscoped method 1ms
 ✓ src/content/validators-barrel-drift.test.ts > packages/shared/src/validators/index.ts barrel drift (T-152 follow-up) > re-exports every export const from every validator module 2ms
 ✓ src/content/onboarding-instructions.test.ts > ONBOARDING_INSTRUCTIONS drift (T-140) > mentions every currently-registered tool name 2ms
 Test Files  6 passed (6)
      Tests  54 passed (54)
 ✓ |core| src/services/stat-block-template.service.test.ts > statBlockTemplateService > create + list round-trips, newest first 41ms
 ✓ |core| src/services/stat-block-template.service.test.ts > statBlockTemplateService > getById returns the template, and NotFoundError when missing 8ms
 ✓ |core| src/services/stat-block-template.service.test.ts > statBlockTemplateService > campaignService.setStatBlockTemplate > persists the choice on the campaign, and null clears it 12ms
 ✓ |core| src/services/stat-block-template.service.test.ts > statBlockTemplateService > campaignService.setStatBlockTemplate > rejects an unknown template and keeps the current choice 9ms
 ✓ |core| src/services/stat-block-template.service.test.ts > statBlockTemplateService > campaignService.setStatBlockTemplate > rejects an unknown campaign 5ms
 Test Files  1 passed (1)
      Tests  5 passed (5)
```

`pnpm --filter @questlog/mcp test`:

```
 Test Files  35 passed (35)
      Tests  222 passed (222)
```

`packages/core`, `vitest run src/services/stat-block-template src/services/campaign src/db`:

```
 Test Files  13 passed (13)
      Tests  96 passed (96)
```

`apps/server`, `vitest run campaign`:

```
 Test Files  1 passed (1)
      Tests  10 passed (10)
```

`pnpm lint`, `pnpm typecheck`, `pnpm build`:

```
 Tasks:    9 successful, 9 total
Cached:    9 cached, 9 total
 Tasks:    9 successful, 9 total
Cached:    8 cached, 9 total
 Tasks:    4 successful, 4 total
Cached:    0 cached, 4 total
```

The full `pnpm test` was left to CI, since another lane shared the machine.

## Exit condition check

- Tests, typecheck and lint: above, with the full suite left to CI.
- `campaign-scoping.test.ts` passes unedited: part of the `packages/mcp` run.
- `create` and `list` round-trip; setting persists and is read with `campaignService.getById`; an unknown template throws `NotFoundError`; `null` clears: `stat-block-template.service.test.ts`.
- Onboarding drift check, barrel drift and the tool contract: part of the `packages/mcp` run.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

One pass. 1 retry: 1 mechanical_lint_typecheck (import order in the new tool test).

## Anything Alex must decide

None.
