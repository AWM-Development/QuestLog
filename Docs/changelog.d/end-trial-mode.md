### Changed — end-trial-mode

- **Trial mode is over.** `trialsPassed` is true, so reviewed PRs merge through `scripts/merge-pr.sh`, which now checks for itself that the reviewer passed that exact commit. The tests that need trial limits no longer depend on the real `budget.json`.
