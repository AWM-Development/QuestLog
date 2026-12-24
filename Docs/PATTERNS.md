# What to copy

Find your row, open the file, copy its shape. Conventions live in the rules file linked under each heading.

## API — rules: `.claude/rules/backend.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A service with typed errors | `packages/core/src/services/inventory.service.ts` | |
| A thin tRPC router | `apps/server/src/routers/search.ts` | Mount it in `apps/server/src/routers/_app.ts`. |
| A protected Fastify route | `apps/server/src/routes/mcp-http.routes.ts` | The auth hook must return the reply it sends. |
| An attempt limit | `apps/server/src/lib/attempt-limiter.ts`, wired in `apps/server/src/routes/mcp-oauth.routes.ts` | Key on the client as that route does, not `request.ip`. |

## Data — rules: `.claude/rules/db.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A migration with a new table | `packages/core/src/db/migrations/0017_hard_jasper_sitwell.sql`, from `packages/core/src/db/schema/tables.ts` | Add the table to the delete order in `packages/core/src/db/global-setup.ts` and `packages/core/src/db/test-helpers.ts`. |
| An additive column | `packages/core/src/db/migrations/0021_cuddly_lucky_pierre.sql` | |
| A shared Zod schema | `packages/shared/src/validators/inventory.ts` | Re-export it from `packages/shared/src/validators/index.ts`. |

## MCP — rules: `.claude/rules/mcp.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A read-only tool | `packages/mcp/src/tools/get-encounter.ts` | Register it in `packages/mcp/src/server.ts` and name it in `packages/mcp/src/content/onboarding-instructions.ts`. |
| A preview-and-confirm pair | `packages/mcp/src/tools/generate-encounter.ts` and `packages/mcp/src/tools/confirm-generate-encounter.ts` | |
| A quick direct-write tool | `packages/mcp/src/tools/add-item.ts` | Skipping preview is a per-tool decision. |

## Web — rules: `.claude/rules/frontend.md`, `.claude/rules/observability-dashboard.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A web page with loading and error states | `apps/web/src/features/campaigns/pages/CampaignListPage.tsx` | |
| A dashboard page with loading and error states | `apps/observability-dashboard/src/features/board/components/BoardPage.tsx` | The dashboard styles with CSS classes, not inline objects. |
| A shared component | `apps/web/src/components/feedback/Alert.tsx` | |
| A data hook | `apps/web/src/features/sources/hooks/useSourcePolling.ts` | |
| A modal | `apps/web/src/features/campaigns/components/modals/CampaignCreateModal.tsx`, on `apps/web/src/components/overlays/Modal.tsx` | Show errors with `Alert`, not its hand-styled line. |

## Scripts and CI — rules: `.claude/rules/scripts.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A dual-mode script | `packages/observability/src/cli.ts` | |
| A CI guard | `packages/ci/src/scope-guard.ts` and `scripts/ci-scope-guard.sh` | Add the script to `packages/ci/package.json` and a step to `.github/workflows/ci.yml`. |
| A hook script | `.claude/hooks/deny-approval-label.sh`, tested by `packages/ci/src/deny-approval-label.test.ts` | Register it in `.claude/settings.json`. |

## Tests — rules: `.claude/rules/backend.md`

| I need to… | Copy | Watch out |
| --- | --- | --- |
| A service test on the real database | `packages/core/src/services/inventory.service.test.ts` | Without `db.transaction()`, use rollback as in `packages/core/src/services/campaign.service.test.ts`. |
| A router test | `apps/server/src/routers/session.test.ts` | |
| An MCP tool test | `packages/mcp/src/tools/encounter-persistence.test.ts` | |
| A component test with mocked tRPC | `apps/web/src/features/campaigns/pages/CampaignListPage.test.tsx` | |

## Known drift

Copy the first form. The files after "not" are left for cleanup tickets.

- Preview descriptions tell the model to summarize before confirming, not as `ARCHIVE_ENTITY_DESCRIPTION` and `UNARCHIVE_ENTITY_DESCRIPTION` do in `packages/mcp/src/content/tool-descriptions.ts`.
- MCP tests read results with `parse()` from `packages/mcp/src/test-helpers.ts`, not inline `JSON.parse` as in `packages/mcp/src/tools/add-item.test.ts`.
- Web code imports `trpc` from `@/lib/trpc.js`, not a feature `api.ts` (`apps/web/src/features/sources/api.ts` is unused, though the frontend rule asks for one).
- Business logic goes in services, not in `apps/server/src/routers/import.ts`, `apps/server/src/routers/source.ts` or the upload route in `apps/server/src/server.ts`.
- Services throw types from `packages/core/src/lib/errors.ts`, not plain `Error` as in `packages/core/src/services/import.service.ts`.
- The tool roster is what `packages/mcp/src/server.ts` registers; `EXPECTED_TOOLS` in `packages/shared/src/testing/mcp-verification.ts` is behind it.
- Web imports use `@/components/…`, not `../../../` chains as in `apps/web/src/features/session-log/pages/SessionListPage.tsx`.
- Form errors use `Alert`, not a hand-styled paragraph as in `apps/web/src/features/campaigns/components/modals/CampaignCreateModal.tsx`.
- Routers import an existing shared schema rather than retype it, as `apps/server/src/routers/source.ts` does for `ListSourcesInput`.
- CI guards use `gitChangedFiles` from `packages/ci/src/guard-utils.ts`, not their own as in `packages/ci/src/gate-guard.ts`.
