## A shorter must-approve list (2026-12-27)

Alex narrowed the list after two night shifts in which it held 5 of 8 and 3 of 7 ticket PRs, against a target of about one in five.

- **A new script in `packages/ci/src/` is not checked for who uses it.** Using it means changing a guard, hook, workflow or existing script, which holds the PR by itself. Once merged, the script is an existing file, so any later change to it is held.
- **Only plain `.ts` names directly in that folder.** A config file, a `.js` beside a `.ts`, or a folder with an index can take effect without any existing file changing.
- **`knip.jsonc` is still on the list.** A new script that needs an entry there still waits for Alex.
