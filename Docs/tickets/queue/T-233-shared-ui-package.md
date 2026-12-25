# T-233 — Shared UI package from the website's components

Milestone ref: M-OBS.11 (`Docs/milestones/MILESTONES_V1_2_MCP.md`)

Complexity tier: L

Strategy-gate flag: yes

Priority: P2

Branch: feat/m-obs/t-233-shared-ui-package

Context files (load ONLY these):
  - Docs/tickets/gated/resolved/G-052-shared-ui-convention-methodology.md
  - apps/web/src/components/ (the whole folder)
  - packages/shared/package.json
  - packages/shared/src/styles/design-tokens.css
  - apps/server/Dockerfile
  - .claude/rules/frontend.md
  - .claude/rules/observability-dashboard.md
  - Docs/PATTERNS.md
  - Docs/DEVELOPMENT_GUIDE.md §5.5

Mockup: none

Runner: claude-code

Model: sonnet

Scope:
  1. New workspace package `packages/ui` (`@questlog/ui`), with `react` and `react-router` as peer dependencies. `packages/shared` stays free of React.
  2. Move these from `apps/web/src/components/` into it, with their tests: `styles.ts`, `Button`, `Chip`, `Card`, `Modal`, `Textarea`, `PageContainer`/`PageHeader`. Move, don't redesign.
  3. Update `apps/web` imports to the new package. Leave no re-export copies behind.
  4. Rules: `.claude/rules/frontend.md` also covers `packages/ui/**`. In `.claude/rules/observability-dashboard.md`, replace the CSS-class styling section: new UI uses `@questlog/ui` and inline style objects as `apps/web` does; `index.css` is only for what inline styles can't express (resets, keyframes, pseudo-elements); existing classes are converted by T-234 to T-236. Copy both bodies to their `.cursor/rules/*.mdc` mirrors.
  5. Update the paths in `Docs/PATTERNS.md` and `Docs/DEVELOPMENT_GUIDE.md` §5.5.
  6. Add the package to `apps/server/Dockerfile` if the image build needs it.

Out of scope: Any change to the dashboard's screens. Any visual change to `apps/web`. New components or variants.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - `apps/web`'s existing tests pass with only import paths changed
  - the moved components' tests run under `packages/ui` in `pnpm test`
  - no file under `apps/web/src` imports from a moved path; `scripts/ci-boundary-guard.sh` and `pnpm dead-code:check` pass

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: Docs/implementation-notes.d/T-233.md written if any non-obvious decision was made,
  Docs/changelog.d/T-233.md written, morning report written.
