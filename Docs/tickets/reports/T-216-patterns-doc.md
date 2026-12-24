# T-216 — PATTERNS.md: what to copy for each kind of change

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-216-patterns-doc
**Diff:** 6 files: `Docs/PATTERNS.md` (new, 70 lines), one line in `AGENTS.md`, and the wrap-up files
**Complexity tier:** D
**Strategy-gate flag:** no

## What shipped

`Docs/PATTERNS.md` names the file to copy for each kind of change, with a "Known drift" list, and `AGENTS.md`'s pointer map links to it.

## Test evidence

Docs-only change, so no database or test suites were run.

```
$ pnpm exec turbo lint typecheck --force --output-logs=errors-only
 Tasks:    18 successful, 18 total
Cached:    0 cached, 18 total
  Time:    7.555s

$ wc -l Docs/PATTERNS.md
      70 Docs/PATTERNS.md

$ while read p; do [ -e "$p" ] && echo "✓ $p" || echo "MISSING $p"; done < paths.txt
✓ .claude/hooks/deny-approval-label.sh
✓ .claude/rules/backend.md
✓ .claude/rules/db.md
✓ .claude/rules/frontend.md
✓ .claude/rules/mcp.md
✓ .claude/rules/observability-dashboard.md
✓ .claude/rules/scripts.md
✓ .claude/settings.json
✓ .github/workflows/ci.yml
✓ apps/observability-dashboard/src/features/board/components/BoardPage.tsx
✓ apps/server/src/lib/attempt-limiter.ts
✓ apps/server/src/routers/_app.ts
✓ apps/server/src/routers/conversation.ts
✓ apps/server/src/routers/import.ts
✓ apps/server/src/routers/search.ts
✓ apps/server/src/routers/session.test.ts
✓ apps/server/src/routers/source.ts
✓ apps/server/src/routes/mcp-http.routes.ts
✓ apps/server/src/routes/mcp-oauth.routes.ts
✓ apps/server/src/server.ts
✓ apps/web/src/components/feedback/Alert.tsx
✓ apps/web/src/components/overlays/Modal.tsx
✓ apps/web/src/features/campaigns/components/modals/CampaignCreateModal.tsx
✓ apps/web/src/features/campaigns/pages/CampaignListPage.test.tsx
✓ apps/web/src/features/campaigns/pages/CampaignListPage.tsx
✓ apps/web/src/features/session-log/pages/SessionListPage.tsx
✓ apps/web/src/features/sources/api.ts
✓ apps/web/src/features/sources/hooks/useSourcePolling.ts
✓ packages/ci/package.json
✓ packages/ci/src/deny-approval-label.test.ts
✓ packages/ci/src/gate-guard.ts
✓ packages/ci/src/guard-utils.ts
✓ packages/ci/src/scope-guard.ts
✓ packages/core/src/db/global-setup.ts
✓ packages/core/src/db/migrations/0017_hard_jasper_sitwell.sql
✓ packages/core/src/db/migrations/0021_cuddly_lucky_pierre.sql
✓ packages/core/src/db/schema/tables.ts
✓ packages/core/src/db/test-helpers.ts
✓ packages/core/src/lib/errors.ts
✓ packages/core/src/services/campaign.service.test.ts
✓ packages/core/src/services/import.service.ts
✓ packages/core/src/services/inventory.service.test.ts
✓ packages/core/src/services/inventory.service.ts
✓ packages/mcp/src/content/onboarding-instructions.ts
✓ packages/mcp/src/content/tool-descriptions.ts
✓ packages/mcp/src/server.ts
✓ packages/mcp/src/test-helpers.ts
✓ packages/mcp/src/tools/add-item.test.ts
✓ packages/mcp/src/tools/add-item.ts
✓ packages/mcp/src/tools/confirm-generate-encounter.ts
✓ packages/mcp/src/tools/encounter-persistence.test.ts
✓ packages/mcp/src/tools/generate-encounter.ts
✓ packages/mcp/src/tools/get-encounter.ts
✓ packages/observability/src/cli.ts
✓ packages/shared/src/testing/mcp-verification.ts
✓ packages/shared/src/validators/
✓ packages/shared/src/validators/index.ts
✓ packages/shared/src/validators/inventory.ts
✓ scripts/ci-scope-guard.sh
```

`paths.txt` holds every backticked path in `Docs/PATTERNS.md`.

## Exit condition check

- All tests green, typecheck clean, lint clean: lint and typecheck pass; no tests run (docs only).
- Every linked path exists: 59 of 59, above.
- Under 80 lines: 70.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Time went on opening candidates. No retries. Usage and cost capture skipped.

## Anything Alex must decide

The diff edits `AGENTS.md`, which is on the must-approve list, so the Human List check needs the `alex-approved` label.
