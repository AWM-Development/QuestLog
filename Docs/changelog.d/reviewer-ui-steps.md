### Changed — reviewer-ui-steps

- The reviewer's worktree of a PR head uses `develop`'s agent files (`CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, `.claude/`).
- On a UI PR, the reviewer copies the screenshots of `test:ui` and of its own script to the scratchpad, also when the run fails, and opens them there. Each run first clears the old screenshots.
