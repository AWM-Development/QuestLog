---
description: Report piled-up build folders, finished worktrees and tracked generated files; optionally delete the build folders
argument-hint: "[--clean]"
---

Run `bash scripts/repo-audit.sh` and show its whole report. It audits the repo holding the current directory.

Arguments: $ARGUMENTS

Pass `--clean` only if the arguments above are `--clean`. It deletes the ignored `.turbo/` and `dist/` folders and nothing else.

Don't act on the rest of the report: don't run the `reap-worktree.sh` commands it prints, and don't delete, ignore or edit anything it names. Those are Alex's call.
