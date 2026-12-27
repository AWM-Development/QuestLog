## A shorter must-approve list (2026-12-27)

Alex narrowed the list after two night shifts in which it held 5 of 8 and 3 of 7 ticket PRs, against a target of about one in five.

- **Who uses a new script in `packages/ci/src/` is judged by what else changes.** Using it from a guard, hook, workflow or existing `packages/ci` file holds the PR by itself. Some scripts that hooks and shifts run, such as `scripts/cloud-setup.sh`, are not on the list, so a PR that also changes any existing file in `scripts/` keeps the new script on it. Once merged, any later change to the script is held.
- **A new test runs in CI at once.** So does one in any other package, so it is not held.
- **"No input" is read from the tool's registration.** The contract snapshot can't tell: a `.refine()` schema publishes no properties, the same as a tool without input.
- **Only plain `.ts` names directly in that folder.** A config file, a `.js` beside a `.ts`, or a folder with an index can take effect without any existing file changing.
- **`knip.jsonc` is still on the list.** A new script that needs an entry there still waits for Alex.
