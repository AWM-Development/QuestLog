---
paths:
  - "apps/web/**"
  - "packages/ui/**"
---

<!-- Mirrored to .cursor/rules/frontend.mdc — edit here first, then copy the body (not frontmatter) over. Do not edit the .mdc directly. -->

# Frontend conventions (`apps/web`, `packages/ui`)

## CSS custom properties only — never Tailwind color utilities

All layout and component styling uses CSS custom property tokens (`Docs/DESIGN_SYSTEM.md` is canonical), applied via inline `style` objects so token references stay auditable. This is the foundation for per-campaign theming (deferred v2 milestone) — a Tailwind color class bypasses it. Tailwind v4 is present for utility classes with no color semantics (spacing, flex, etc.) only; there is no `tailwind.config.js` in v4, don't create one.

There is no single `--accent`. Each entity type has its own hue. `--accent` aliases `--ent-npc` only until `Docs/milestones/MILESTONES_WEB.md` ticket 1.2 makes it a neutral control color; don't add new uses that rely on it being the NPC color. Four background depth planes only: `--bg-void` → `--bg-surface` → `--bg-elevated` → `--bg-focal` — don't invent a fifth.

## Component-first — reach for a shared component before a raw element

Check `packages/ui/src/` (`@questlog/ui`) and `apps/web/src/components/` before writing a raw `<button>`/`<input>`/`<div style={...}>`. `@questlog/ui` holds what more than one app can use (`buttons|inputs|surfaces|overlays|layout/`); `apps/web/src/components/` holds what only the website uses (`buttons|inputs|surfaces|feedback|utilities/`). Import from the file path directly (`@questlog/ui/buttons/Button.js`, `@/components/feedback/Alert.js`) — `@questlog/ui` has no barrel and `apps/web` re-exports nothing from it. Style presets in `@questlog/ui/styles.js` (`buttonAccent`, `chipBase`, etc.) are internal implementation details of those components; feature code does not import them directly. Full component/preset inventory: `Docs/DEVELOPMENT_GUIDE.md §5.5`.

## Feature co-location

Each feature under `src/features/<name>/` owns its `components/`, `pages/`, `hooks/`, and `api.ts` (tRPC hook wrappers). Don't scatter feature-specific code into shared directories.

## Chat and session screens change only through website tickets

`features/agent-chat/` and `features/session-log/` (chat UI, TipTap editor, entity linking UI) are replaced step by step by the tickets in `Docs/milestones/MILESTONES_WEB.md`. Change them only when a ticket from that plan, or a bug ticket, says so. Otherwise add no features, and keep their tests green if you touch shared code they depend on.
