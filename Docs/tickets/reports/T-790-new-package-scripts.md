# T-790 — A new package with ordinary scripts merges without Alex

**Outcome:** won't-fix
**Replaced by:** T-827 (#844)
**Diff:** none. No application code touched, and no work had started

## Finding

T-827 shortened the must-approve list, so a new package with ordinary scripts already merges on a passing review. Scripts that pnpm runs by itself, such as `postinstall`, still wait for Alex, in a new file too. The word-for-word comparison this ticket asked for has nothing left to do.

## Decision (Alex, 2026-12-29)

Close as not planned. The instruction is in T-827's scope.
