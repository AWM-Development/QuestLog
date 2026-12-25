### Changed — night-shift-wrapup

- A night shift's PRs and commits are titled by date and ticket ("Night shift Dec 24: report and new tickets (T-238 to T-245)"), not by shift id.
- Every review finding left open needs a ticket, or a reason for none, before the shift record is written.
- "For Alex" lists only what only Alex can do, with a count, and the morning email opens with the same kind of sentence.
- With merging on, a reviewer reviews and merges the shift's plans and record PRs.
- Review depth follows the size and risk of a change.

### Fixed — night-shift-wrapup

- A review verdict above a cloud session's comment footer now counts. Closes T-241.
- A "Ready to merge:" line quoted inside a comment no longer passes a PR, and a FAIL written out of format now blocks.
