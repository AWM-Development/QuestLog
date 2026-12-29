# T-769 — Session screens leave out monsters, player characters and rules

**Outcome:** won't-fix
**Replaced by:** T-877 (#877)
**Diff:** none. No application code touched, and no work had started

## Finding

The session screens keep their own list of five entity types, so `pc`, `monster` and `rule` are missing from the detected-entities panel, the hover card and quick-create. T-877 moves those screens to the shared `EntityType`, adds an icon and color for all eight types, and removes the hover card. Doing this ticket first would mean building the same change twice.

## Decision (Alex, 2026-12-29)

Close as not planned. The three types stay missing until T-877 ships.
