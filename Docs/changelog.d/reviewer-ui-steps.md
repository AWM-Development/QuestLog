### Changed — reviewer-ui-steps

- On a UI PR, the reviewer copies the screenshots of `test:ui` and of its own script to the scratchpad, also when the run fails, and opens them there, and reads the head's source with `git show` and `git grep`, not by opening files in the review worktree.
