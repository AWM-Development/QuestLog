# T-126 — Repo hygiene audit command

Milestone ref: M-EFFICIENCY.14

Complexity tier: S

Strategy-gate flag: no

Priority: P2

Branch: feat/m-efficiency/t-126-repo-hygiene-audit-command

Context files (load ONLY these):
  - .gitignore (confirm which of `.turbo/`, `dist/`, `tmp/worktrees/` are already gitignored vs. tracked)
  - Docs/tickets/reports/T-117-github-actions-lean-audit.md (precedent for the keep/consolidate/remove finding format this command's report output should follow)
  - Docs/tickets/done/T-046-executor-usage-capture-hook.md (shape and location of the `*.usage.json` artifacts under `Docs/tickets/cost-reports/`)
  - Docs/tickets/done/T-053-observability-store-schema-ingestion.md (confirms no historical backfill exists — the audit must not assume old files are already in the store)
  - Docs/tickets/queue/T-095-wire-observability-ingestion-into-executor-routine.md (once merged: confirms live ingestion is real before recommending file removal)
  - Docs/tickets/COMMANDS.md (convention for documenting a new pipeline command)
  - .claude/commands/command-help.md (existing command file shape to mirror for a new `.claude/commands/repo-audit.md`)

Mockup: none

Model: sonnet

Scope: A re-runnable audit command (`.claude/commands/repo-audit.md`, backed by a script under `scripts/`) covering two distinct kinds of accumulating junk:
  1. **Local, gitignored build/cache artifacts** — reports disk usage for `.turbo/` (root + each workspace package's own `.turbo/`), `dist/`, and any `tmp/worktrees/` entries whose branch has already merged into `develop` (per the merge ledger from T-116, `.merge-ledger.json` on the `ticket-ledger` branch, or a live check if the ledger doesn't cover it) or no longer exists on the remote. Supports a `--clean` flag that safely removes only these regenerable, already-gitignored paths — never anything tracked in git.
  2. **Tracked files that look like accumulating generated/derived data** — a report-only pass (no `--clean` path; deletion of tracked history is Alex's call, not the command's) flagging candidates by name, following T-117's `keep | consolidate | remove | tighten` tagging convention. Must explicitly evaluate and name `Docs/tickets/cost-reports/*.usage.json`: confirm (by this point, T-095 has merged) that live ingestion into the observability store is wired in, note that historical files still have no backfill path into the store (per T-053's explicit out-of-scope), and tag the finding accordingly — e.g. `remove` once backfilled, or `keep-until-backfilled` if backfill hasn't happened, rather than assuming removal is already safe.
  - Command output format mirrors T-117's audit doc shape (numbered findings, summary punch list table) but is produced by running the command, not hand-written — so a future run reflects current repo state rather than a stale one-time snapshot.
  - `Docs/tickets/COMMANDS.md` gets a new entry describing the command per that file's existing convention.

Out of scope:
  - No automatic deletion or gitignoring of any tracked file — `Docs/tickets/cost-reports/` and any other tracked-file finding are reported only; acting on a report-only finding is a separate, later decision (a follow-up ticket or a direct Alex-authored change, same pattern T-117 → T-120–124 followed).
  - No backfill of historical `*.usage.json` files into the observability store — that's a distinct, already-named gap from T-053, not silently bundled into this ticket's scope.
  - No CI workflow integration (e.g. running this on a schedule or failing a PR on findings) — this is a manually-invoked command for now, not an enforcement gate.
  - No changes to `.gitignore` itself, even if the audit finds a path that arguably should be added — name it as a finding, don't act on it.

Exit condition (machine-checkable):
  - all tests green, typecheck clean, lint clean
  - running the command against this repo's current state produces a report that lists `.turbo/` and any stale `tmp/worktrees/` entries under the local-artifact section, and explicitly evaluates `Docs/tickets/cost-reports/` under the tracked-files section with a stated tag
  - `--clean` against a fixture directory tree (a scratch copy, not the real repo) removes only the gitignored artifact paths and leaves every tracked-equivalent path untouched — asserted directly, not just described

Iteration cap: 3 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_2_MCP.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.

## Plan

**Goal:** Alex can run one command to see what junk has built up in the repo, and clear the safe part.

**Steps:**
  1. Failing test first — new `packages/ci/src/repo-audit.test.ts`, running the script against a fixture git repo in a temp directory: `--clean` removes only the ignored build folders, keeps tracked files, and the report names each finding.
  2. `scripts/repo-audit.sh [--clean]`, run on the repo holding the current directory. Local section: size of each `.turbo/` and `dist/` (root, `apps/*`, `packages/*`), and each registered worktree under `tmp/worktrees/` whose branch is merged into `origin/develop` or gone from the remote. A squash merge leaves no ancestry, so ask for a merged PR with the REST call in `COMMANDS.md` § "GitHub calls"; if GitHub can't be reached, report the worktree as unknown, never as stale. A branch with no commits of its own counts as in use, never as merged: a lane that has just started looks like that.
  3. Tracked section, report only: count and total size of `Docs/tickets/cost-reports/*.usage.json`, tagged `keep-until-backfilled`, because old files have no way into the observability store (T-053). Check whether live ingestion is wired in and say so in the finding. Also list any other tracked folder holding more than 50 generated `.json` files.
  4. `--clean` deletes a `.turbo/` or `dist/` only after `git check-ignore` confirms it and `git ls-files` shows nothing tracked inside. It never deletes a worktree: it prints the `scripts/reap-worktree.sh <name>` command for each stale one. No `--force`, no path from outside the repo, no following symlinks.
  5. Output: numbered findings, then a summary table with a `keep | consolidate | remove | tighten` tag.
  6. `.claude/commands/repo-audit.md`: a short command that runs the script and shows its report. Add a row to the table in `Docs/tickets/COMMANDS.md`.

**Reuse map:**
  - worktree listing and refusal style → `scripts/reap-worktree.sh`
  - shell-script test with a fixture repo → `gitFixture` in `packages/ci/src/test-helpers.ts`, `packages/ci/src/lane-databases.test.ts`
  - merged-PR lookup → `Docs/tickets/COMMANDS.md` § "GitHub calls"
  - command file → `.claude/commands/command-help.md`
  - finding format → `Docs/tickets/reports/T-117-github-actions-lean-audit.md`

**New abstractions allowed:** none

**Files in scope:**
  - scripts/repo-audit.sh
  - packages/ci/src/repo-audit.test.ts
  - .claude/commands/repo-audit.md
  - Docs/tickets/COMMANDS.md

**Tests:** the fixture test fails first and passes after, including a tracked file inside `dist/` that must survive. Run the real report (without `--clean`) on this repo and paste it in the PR.

**Risk:** escalate — it adds a file under `.claude/`, so Alex approves the merge.

**Agent:** Sonnet
