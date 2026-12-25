---
description: Run one named ticket now, through the shift loop
argument-hint: T-###
---

The ticket id is `$ARGUMENTS`. If it is empty, ask Alex which ticket before doing anything else.

1. `git fetch origin develop && git show origin/develop:Docs/tickets/EXECUTOR_ROUTINE.md`, and read it in full.
2. `bash scripts/start-shift.sh --dry-run --only T-###`. If the ticket is skipped, report the reason and stop: naming it reruns one whose PR was closed without merge, but never jumps a `Gated on:`, an unmet `Blocked on:`, an open PR or a claimed branch.
3. Follow the routine for this ticket alone, with `--only T-###` wherever it runs `--pick`. In step 4, also set its `Priority:` to `P0`, so its PR waits for Alex.

The shift's budget and time limits apply.
