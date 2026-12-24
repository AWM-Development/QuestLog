# T-136 — Add `knip` for automated unused-export / dead-code detection

**Outcome:** shipped
**Branch:** chore/m-audit/t-136-dead-code-detection-tooling
**Diff:** see the PR
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`pnpm dead-code:check` runs knip 6.57.0 over the workspace and compares its findings, by type, file and name, with `knip-baseline.json`. CI runs it as one step of the `Lint · Typecheck · Test` job. A new finding fails, and so does a baseline entry that no longer occurs.

## Test evidence

The first pushed commit (`91057730`) failed CI's Typecheck: knip's zod 4 had moved the Anthropic and MCP SDKs in `core` and `mcp` off zod 3. The "18 of 18" claimed then was not an uncached run of that lockfile.

- Red: `dead-code-guard.test.ts` first failed with `Failed to load url ./dead-code-guard.js`; the review fixes' tests failed 16 of 18 before the code.
- `pnpm turbo lint typecheck build --force`: 22 of 22, 0 cached.
- core 605 of 605, mcp 187 of 187, server 218 of 218, observability 55 of 55 (one git test timed out once under load and passed on rerun), mcp-stdio 5 of 5.
- ci 507 of 507 (with `--testTimeout=120000`), web 262 of 262, observability-dashboard 77 of 77.
- Lockfile: each workspace's production dependency closure is identical to develop's. Dev-only peers moved: `vite`, `vitest` and their plugins now resolve `jiti` 2.7.0 (was 2.6.1) and `yaml` 2.9.1, both from knip.

Real run on the clean tree:

```
✅ Dead-code guard passed — no new findings (75 in knip-baseline.json).
```

Real run with a temporary unused export, file and dependency:

```
❌ 3 new findings not in knip-baseline.json:
   unused dependency `left-pad` in apps/web/package.json
   unused export `zzUnusedProbe` in packages/core/src/services/inventory.service.ts
   unused file apps/web/src/zz-orphan.ts
```

## Exit condition check

- Tests, typecheck, lint: above.
- The check runs clean against the current tree with its baseline. `pnpm knip` alone lists the baselined findings.
- `agent-chat/` and `session-log/` are in `ignore` in `knip.jsonc`.

## First run: what it found

"Unused" below means nothing imports it. Confidence is that it is safe to remove.

| Group | Items | Confidence |
| --- | --- | --- |
| Component barrels nobody imports | `apps/web/src/components/{buttons,feedback,layout,overlays,surfaces,utilities}/index.ts` | High |
| Dead code | `ErrorBoundary` class (its barrel is its only importer; `RouteErrorBoundary` is used); `entityLink`, `entityColors`, `overlineLabel`, `hoverCard`, `elevatedCard` in `apps/web/src/components/styles.ts` | High |
| Unused devDependencies | `msw` (web), `@testing-library/user-event` (observability-dashboard), `@types/pdf-parse` (core; `pdf-parse` ships its own types) | High, High, Medium |
| Tiptap dependencies (web) | `extension-link`, `extension-underline` (starter-kit brings them), `extension-bubble-menu`, `extension-floating-menu` (optional dependencies of `@tiptap/react`) | Medium: only the frozen session editor uses Tiptap |
| `apps/web/src/features/sources/api.ts` | Unused file | Medium: the frontend rule asks for one |
| Barrel re-exports nobody imports through | `campaigns/index.ts`, `campaigns/components/modals/index.ts`, `sources/components/{import,library}/index.ts`, `packages/mcp/src/index.ts`, the schemas in `packages/shared/src/validators/index.ts` | Medium |
| Shared types and constants never imported | `CampaignTheme`, `CampaignStatus`, `ConversationStatus`, `MessageRole`, `SessionStatus`, `SourceType` and their arrays; `SourceKind`, `SourceSchemaType` | Medium |
| Used only by tests | `guessEntityType`, `findProperNounSpans`, `createMemoryStorage`, `FAKE_HOSTED_DB_URL`, `REQUIRED_REPORT_HEADINGS`, `findTicketFile`, `runGh` (observability), `packages/mcp/src/contract/snapshot.ts` | Low: most are exported for their tests on purpose |
| Only the `export` keyword is extra | `runGh` (core), `ENCOUNTER_EXTRACTION_TEXT_MARKER`, `EMBEDDING_MODEL`, `VOYAGE_EMBEDDINGS_URL`, `runShiftLimitsCli`, `EXIT` in `watch-dev.ts`, `DRILLDOWN_GRID_TEMPLATE`, `TrpcTestProvider`, `close` and `createFixtureLlmService` (mcp test helpers), the schemas in `shared/src/validators/{source,board,comment,mcp}.ts` | High |

Not dead, and configured instead: `apps/server/scripts/verify-mcp-remote.ts` and `shift-limits.ts` are entry points; `@anthropic-ai/sdk`, `mammoth` and `pdf-parse` in the server are runtime dependencies of the bundle.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. 0 retries. A leftover probe config (`knip.json`) shadowed `knip.jsonc` for one baseline run, which was regenerated.

## Anything Alex must decide

- None. A PR that adds baseline entries or changes `knip.jsonc` is now on the must-approve list; the rule takes effect once it is on `develop`.
