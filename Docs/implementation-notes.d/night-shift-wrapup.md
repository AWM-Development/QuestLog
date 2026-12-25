## night-shift-wrapup — how a shift ends (2026-12-24)

- **The title goes through a file** (`tmp/shift-title`). After the deadline the shift hook allows `bash` only for the record script, so a `$(…)` in `gh api` would be refused; `-F title=@…` and `git commit -F` read the file instead.
- **One `--filed` entry covers one finding.** A ticket that covers two takes a second `none:"<reason>"`. A review with notes and no `Open findings:` line needs at least one entry, so a missing count can't read as zero.
- **The merge after the deadline is matched whole** (`MERGE_RE` in `shift-limits.ts`): the hook can't tell which PR a number names, so it asks only that the shift record exists and the save window is open.
- **The strategy-doc backlog counts as one thing** in the morning email's opening sentence. Counting each would mean it rarely says "Nothing needs you".
