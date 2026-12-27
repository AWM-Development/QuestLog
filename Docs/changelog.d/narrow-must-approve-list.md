### Changed — narrow-must-approve-list

Two kinds of PR no longer wait for the `alex-approved` label: one that adds a new script directly in `packages/ci/src/`, and one whose only change to the MCP contract test lists new tools that take no input. Wiring a script into a guard, hook or shift script, or changing an existing one, still waits, as does a new script beside a change to any existing file in `scripts/`. The script's own entry in `knip.jsonc` doesn't wait either; any other change to that file does.
