# T-188 — `get_entity` name lookup reports match quality (exact vs. fuzzy + score)

Milestone ref: `Docs/milestones/MILESTONES_BUGS.md` § M-BUG.9

Complexity tier: S

Strategy-gate flag: no

Priority: P0

Blocked on: T-184 — must be merged into develop first (T-183 and T-184 both rewrite `getByName` and `get-entity.ts`; serializing behind them avoids a three-way conflict on the same loop)

Branch: feat/m-bug/t-188-get-entity-match-quality

Context files (load ONLY these):
  - `packages/core/src/services/entity.service.ts` (`getByName`, `trigramSimilarity`, `FUZZY_THRESHOLD`, `wordSimilarityCandidateFilter`, plus T-183's `parentEntityId` scoping and `AmbiguousEntityError` once merged)
  - `packages/mcp/src/tools/get-entity.ts`
  - `packages/shared/src/validators/entity.ts` (`GetEntityInput`)
  - `packages/mcp/src/content/tool-descriptions.ts` (`GET_ENTITY_DESCRIPTION`)
  - `.claude/rules/mcp.md` § "Agent-interaction philosophy", § "Error shape"
  - `Docs/archive/FIELD_REPORT_ASH_KEEP_2026-10.md` (§ item 6 "Fuzzy-match false hit": the failure this fixes)

Mockup: none

Runner: claude-code

Model: sonnet

Scope: A name lookup for an entity that doesn't exist currently returns a *different* entity with no signal. Prod repro: `get_entity` with name "Ash Keep — Caldera Heat", before it existed, returned "Ash Keep", because the trigram score cleared `FUZZY_THRESHOLD = 0.4`. An agent doing fetch-then-update would write to the wrong entity. Make match quality explicit:

1. **Service**: add `entityService.getByNameWithMatch(...)`, taking the same parameters as `getByName` after T-183 (including the optional `parentEntityId`) and returning `{ entity, match: "exact" | "fuzzy", score }`.
   - `"exact"` means the candidate's name equals the query after `trim()` + case-insensitive comparison.
   - If an exact candidate exists, it wins over any higher-scoring fuzzy candidate.
   - `score` is the `trigramSimilarity` value for fuzzy matches, and always exactly `1` for exact matches (even when case or whitespace differ and the raw trigram score would be lower).
   - T-183's `AmbiguousEntityError` behavior is unchanged.
   - `getByName` keeps its current signature and return type and delegates (`(await getByNameWithMatch(...)).entity`), so existing callers and T-183's tests are untouched.
2. **`GetEntityInput`**: add optional `exact: z.boolean().optional()`, valid only with `name`. When `true`, a fuzzy-only best match throws `NotFoundError` (→ the existing `NOT_FOUND` shape), so "does an entity with exactly this name exist?" becomes one reliable call.
3. **`get-entity.ts`**: for name lookups only, add `match: { type: "exact" | "fuzzy", score, query }` to the response. Omit it entirely for `entityId` lookups, so the id-lookup JSON shape is unchanged (same "omit, don't null" convention as `linkedEntity`).
4. **`GET_ENTITY_DESCRIPTION`**: document `exact` and `match`. Tell the calling model, per `.claude/rules/mcp.md`'s agent-interaction philosophy: a `fuzzy` match is a *suggestion*, not proof the named entity exists. Before writing to a fuzzy-matched entity's id, confirm with the user. To check existence before creating, pass `exact: true`.
5. Tests: service tests in `entity.service.test.ts` and tool tests in `packages/mcp`, covering the exit conditions below.

Out of scope: Changing `FUZZY_THRESHOLD` or the candidate filter. Unicode or punctuation normalization beyond `trim()` + case-folding (e.g. em dash vs. hyphen). If that turns out to matter, it's a follow-up. `match` info on `list_entities`, `detectSpans`/`log_session` auto-linking, or any other caller of the fuzzy matcher. Any write-tool changes (`update_entity` etc. already take ids, not names).

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - with only an entity named "Ash Keep" seeded, `get_entity({ name: "Ash Keep — Caldera Heat" })` returns the "Ash Keep" entity with `match.type === "fuzzy"` and `match.score < 1`
  - same seed: `get_entity({ name: "Ash Keep — Caldera Heat", exact: true })` returns the `NOT_FOUND` error shape
  - `get_entity({ name: "  ash keep " })` returns `match.type === "exact"`, `match.score === 1`
  - with "Ash Keep" and "Ash Keep Gate" both seeded, `get_entity({ name: "Ash Keep" })` returns "Ash Keep" (exact wins)
  - `get_entity({ entityId })` responses contain no `match` key

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_BUGS.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.

## Plan

**Goal:** Looking up a name that doesn't exist no longer passes off a similar entity as the one asked for.

**Steps:**
  1. Failing service tests first — `packages/core/src/services/entity.service.test.ts`, beside "entityService.getByName ties". Cover: exact, fuzzy with `score < 1`, case and outer spaces giving exact with score 1, exact beating a fuzzy row, `exactOnly` with only a fuzzy row → `NotFoundError`, `exactOnly` with fuzzy rows tied across two parents → `NotFoundError` (not `AmbiguousEntityError`), and two exact rows under different parents → `AmbiguousEntityError`.
  2. `packages/core/src/services/entity.service.ts`: move `getByName`'s body into `getByNameWithMatch`, same parameters plus a last optional `exactOnly = false`. After the candidate query, split off the rows whose `normalizeName` equals the query's. If there are any, only they compete, each scoring 1. If there are none and `exactOnly` is set, throw `NotFoundError`. Otherwise score by `trigramSimilarity` as now. The tie check then runs unchanged on whichever set competed. Return `{ entity, match, score }`.
     Decide exact by name and never by `score === 1`: two different names can share a trigram set.
  3. `getByName` keeps its signature and becomes `(await entityService.getByNameWithMatch(...)).entity`. Its existing tests pass unedited.
  4. `packages/shared/src/validators/entity.ts`: add `exact` to `GetEntityInput`, with a refine like the `parentEntityId` one: "exact is only valid with name".
  5. Failing tool tests, then `packages/mcp/src/tools/get-entity.ts`: name lookups call `getByNameWithMatch`, passing `exact`, and add `match: { type, score, query }`. Id lookups have no `match` key.
  6. `GET_ENTITY_DESCRIPTION` in `packages/mcp/src/content/tool-descriptions.ts` as Scope item 4 says, then `pnpm --filter @questlog/mcp contract:update`.

**Reuse map:**
  - name comparison → `normalizeName` in `entity.service.ts` (it also collapses inner spaces, which is wanted)
  - top score and ties → `topScoringRows` and the existing `AmbiguousEntityError` block; move them, don't copy them
  - input rule → the `parentEntityId is only valid with name` refine in `GetEntityInput`
  - omitted key → `linkedEntity` in `get-entity.ts`
  - tool tests → the "sub-entities (T-184)" block in `get-entity.test.ts`, with its `getEntity` helper

**New abstractions allowed:** `entityService.getByNameWithMatch`

**Files in scope:**
  - packages/core/src/services/entity.service.ts
  - packages/core/src/services/entity.service.test.ts
  - packages/shared/src/validators/entity.ts
  - packages/mcp/src/tools/get-entity.ts
  - packages/mcp/src/tools/get-entity.test.ts
  - packages/mcp/src/content/tool-descriptions.ts
  - packages/mcp/src/content/tool-descriptions.test.ts
  - packages/mcp/src/contract/tools.snapshot.json

**Tests:** steps 1 and 5 fail before and pass after, covering every exit condition. All existing `getByName` tests pass unedited.

**Risk:** routine — one new optional input and one new output key.

**Agent:** Sonnet
