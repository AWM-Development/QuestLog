# T-719 — The rail's combat tracker link leads nowhere

**Outcome:** won't-fix
**Replaced by:** T-878 (#878)
**Diff:** none. No application code touched, and no work had started

## Finding

The side rail links to `campaign/:id/combat`, which has no page. T-878 replaces the whole rail with a top bar, so the link goes with it. Fixing it here would change a file that ticket deletes.

## Decision (Alex, 2026-12-29)

Close as not planned. The dead link stays until T-878 ships.
