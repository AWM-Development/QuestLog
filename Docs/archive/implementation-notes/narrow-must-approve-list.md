## A shorter must-approve list (2026-12-27)

Alex narrowed the list after two night shifts in which it held 5 of 8 and 3 of 7 ticket PRs, against a target of about one in five.

- **Who uses a new script in `packages/ci/src/` is judged by what else changes.** Using it from a guard, hook, workflow or existing `packages/ci` file holds the PR by itself. Some scripts that hooks and shifts run, such as `scripts/cloud-setup.sh`, are not on the list, so a PR that also changes any existing file in `scripts/` keeps the new script on it. Once merged, any later change to the script is held.
- **A new test runs in CI at once.** So does one in any other package, so it is not held.
- **The contract test checks that a listed tool takes no input, by asking the running server.** Neither the snapshot nor the source text can tell: a `.refine()` schema publishes no properties, and a schema can be set after registration. The guard only checks that nothing else in the test changed.
- **Only plain `.ts` names directly in that folder.** A config file, a `.js` beside a `.ts`, or a folder with an index can take effect without any existing file changing.
- **`knip.jsonc` clears only for an entry naming a script the same PR adds.** The entry marks the script as run by hand, so the dead-code check doesn't call it unused. The guard compares both the parsed files and their text, where only commas and spacing may differ besides the new names. Parsing alone isn't enough: knip has its own parser, which ends comments and expands braces differently, so a setting could show to one and not the other. A script nothing runs still counts as a use of what it imports; the review of a PR has to catch that.
