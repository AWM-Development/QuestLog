# T-136 — Add `knip` for automated unused-export / dead-code detection

**Outcome:** shipped
**Branch:** chore/m-audit/t-136-dead-code-detection-tooling
**Diff:** see the PR
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`pnpm dead-code:check` runs knip 6.57.0 over the workspace and compares its findings, by type, file and name, with `knip-baseline.json`. CI runs it as one step of the `Lint · Typecheck · Test` job. A new finding fails, and so does a baseline entry that no longer occurs.

## Test evidence

- Red: `dead-code-guard.test.ts` failed with `Failed to load url ./dead-code-guard.js`.
- `pnpm turbo lint typecheck`: 18 of 18 tasks. `pnpm turbo build`: 4 of 4.
- `@questlog/ci`: 489 of 489 after merging develop (with `--testTimeout=120000`; at default timeouts 11 git and shell tests timed out on a machine at load 100).
- `@questlog/web`: 262 of 262. `@questlog/observability-dashboard`: 77 of 77.
- The database suites (core, mcp, server, observability) were not run here.

Real run on the clean tree:

```
✅ Dead-code guard passed — no new findings (67 in knip-baseline.json).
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
| Only the `export` keyword is extra | `runGh` (core), `ENCOUNTER_EXTRACTION_TEXT_MARKER`, `EMBEDDING_MODEL`, `VOYAGE_EMBEDDINGS_URL`, `runShiftLimitsCli`, `EXIT` in `watch-dev.ts`, `DRILLDOWN_GRID_TEMPLATE`, `TrpcTestProvider`, `close` and `createFixtureLlmService` (mcp test helpers), the schemas in `shared/src/validators/{source,board,comment,mcp}.ts` | High |

Not dead, and configured instead: `apps/server/scripts/verify-mcp-remote.ts` and `shift-limits.ts` are entry points; `@anthropic-ai/sdk`, `mammoth` and `pdf-parse` in the server are runtime dependencies of the bundle.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. 0 retries. A leftover probe config (`knip.json`) shadowed `knip.jsonc` for one baseline run, which was regenerated.

## Anything Alex must decide

- `knip.jsonc` and `knip-baseline.json` are not on the must-approve list. Every cleanup PR removes baseline lines, so listing the file by path would hold those for no benefit. A rule that holds only added baseline lines would be narrower, and is not built here.
