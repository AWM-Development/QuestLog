# T-853 — Load the 2014 rules, conditions and spells

**Outcome:** shipped
**Branch:** feat/m-compendium/t-853-load-2014-rules-spells
**Diff:** 23 files, mostly the three source JSON files and the excerpts
**Complexity tier:** not set on the ticket
**Strategy-gate flag:** yes

## What shipped

`compendium:load` fills the rules library with the SRD 5.1 rules, conditions and spells and indexes them with Voyage. It runs locally and from the built server image. `ruleLibraryService` gained `syncRuleSet` and `indexMissing`.

## Test evidence

Red before the implementation:

- `srd-5.1.test.ts`: `Failed to load url ./srd-5.1.js`, `Test Files  1 failed (1)`.
- `load.test.ts`: `Test Files  1 failed (1)`, `Tests  no tests` (no `load.js`).
- `build.compendium.test.ts`: `Cannot find module '.../dist/compendium/load.js'`, `Tests  1 failed (1)`.

Green: `pnpm lint` (9 of 9 tasks), `pnpm typecheck` (9 of 9), `pnpm build` (3 of 3), `pnpm dead-code:check` (passed), and `pnpm test`:

```
ui             Test Files  6 passed (6)    Tests    50 passed (50)
mcp-stdio      Test Files  3 passed (3)    Tests     7 passed (7)
observability  Test Files  9 passed (9)    Tests    56 passed (56)
server         Test Files 20 passed (20)   Tests   370 passed (370)
web            Test Files 49 passed (49)   Tests   333 passed (333)
ci             Test Files 41 passed (41)   Tests  1922 passed (1922)
mcp            Test Files 38 passed (38)   Tests   275 passed (275)
core           Test Files 53 passed (53)   Tests  1066 passed (1066)
```

The new tests on their own:

```
 ✓ |core| src/compendium/srd-5.1.test.ts (30 tests) 45ms
 ✓ |core| src/compendium/load.test.ts (9 tests) 3531ms
 ✓ scripts/build.compendium.test.ts (1 test) 1216ms
```

## Exit condition check

- 15 conditions, 319 spells, and Grappling with its drag sentence and its link to Grappled: `srd-5.1.test.ts`, `load.test.ts` "stores the set, the counts and the links".
- No heading in a rule's text: `srd-5.1.test.ts` "leaves no heading in a rule's text".
- Second load changes nothing and calls nothing; one changed entry is re-indexed under its id: `load.test.ts`.
- 21 entries match the second source: `srd-5.1.test.ts`, with the Grappling difference written in the test.
- Lore retrieval and entity detection unchanged: `load.test.ts` first test.
- Built bundle runs against a migrated database: `build.compendium.test.ts`.
- The command run twice by hand through `pnpm --filter @questlog/server compendium:load`, without a key: `Added 584`, then `unchanged 584`.
- Deferred, for Alex: run on dev, then prod. No call to the real Voyage API was made here.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

The plan held as written. One addition: `scratch-test-db.ts` needed a hand-added line in `knip-baseline.json`, because only tests use it.

**Retry log:** 0 retries.

## Anything Alex must decide

This PR changes the build and adds a command, so it waits for his approval.
