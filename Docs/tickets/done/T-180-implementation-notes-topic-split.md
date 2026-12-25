# T-180 — Split IMPLEMENTATION_NOTES.md into topic files

Milestone ref: cross-cutting pipeline/docs decision (ad hoc — resolved via
  `/ungate`, same framing `G-013`/`T-104` used; not an unticketed milestone
  task in its own right)

Complexity tier: D

Strategy-gate flag: yes

Priority: P1

Branch: chore/m-pipeline/t-180-implementation-notes-topic-split

Context files (load ONLY these):
  - Docs/IMPLEMENTATION_NOTES.md (the file being split — read in full)
  - Docs/tickets/gated/resolved/G-040-implementation-notes-doc-restructure.md
    (this ticket's own resolution — taxonomy, cross-cutting-entry rule,
    and why CHANGELOG.md is explicitly out of scope)
  - .claude/skills/archive-implementation-notes/SKILL.md (audits
    `IMPLEMENTATION_NOTES.md` section-by-section today; needs to operate
    over the new multi-file structure instead)
  - Docs/tickets/gated/resolved/G-013-documentation-duplication-reduction-strategy.md
    (cite-not-restate rule — governs how a cross-cutting entry's secondary
    topic file should point at its primary one, rather than duplicating it)

Mockup: none

Runner: claude-code

Model: sonnet

Scope: Replace the single `Docs/IMPLEMENTATION_NOTES.md` file with a
  `Docs/implementation-notes/` directory of five topic files, by area:
  `database.md`, `pipeline-executor.md`, `backend-services.md`,
  `frontend.md`, `tooling-infra.md`. Move every existing `## T-###`/
  `## G-###` entry (and the pre-existing umbrella sections — Database
  Migrations, Tooling, TypeScript & Module Resolution, Database, Agentic
  pipeline) into whichever topic file matches its primary subject —
  content relocation only, do not edit, re-litigate, or "clean up" any
  entry's actual rationale while moving it. A cross-cutting entry (touches
  more than one area, e.g. T-069's worktree convention) lives under its
  single most-central topic; if another topic file's content genuinely
  depends on it, add a one-line pointer there instead of duplicating the
  entry (per `G-013`'s cite-not-restate rule) — do not invent a sixth
  "cross-cutting" file.
  Add `Docs/implementation-notes/README.md` as the new canonical entry
  point: a corrected purpose blurb (the old file's "Read at the start of
  every session" is no longer true post-T-085 — replace with something
  like "excerpted into ticket bodies as needed; read in full only for
  audit/maintenance sessions"), plus an index table mapping every
  `T-###`/`G-###` id to the topic file it now lives in. This table is a
  human-navigation aid, not a citation-resolution mechanism — rewriting
  the ~90 live `IMPLEMENTATION_NOTES.md § T-###`-style citations elsewhere
  in the repo to name the new files directly is T-181's job, not this
  ticket's.
  Delete `Docs/IMPLEMENTATION_NOTES.md` once its content is fully moved.
  Update `.claude/skills/archive-implementation-notes/SKILL.md` to audit
  `Docs/implementation-notes/*.md` (all five topic files) instead of the
  single old path.
  Leave `Docs/IMPLEMENTATION_NOTES_ARCHIVE.md` untouched — the archive
  target doesn't change, only the source structure feeding it.

Out of scope:
  - Rewriting any of the ~90 live citations of
    `IMPLEMENTATION_NOTES.md § T-###` in code comments, rule files
    (`.claude/rules/*.md`, `.cursor/rules/*.mdc`), or queue/backlog ticket
    bodies — that's T-181 (`Blocked on: T-180`), since it needs this
    ticket's final file names to exist first.
  - Editing the substance of any moved entry.
  - Extending CHANGELOG.md's cite-not-restate posture — G-040's resolution
    explicitly leaves `CHANGELOG.md` as-is.
  - Touching `done/`/`archive/`/`reports/` ticket files that cite the old
    path — those are frozen point-in-time records (`G-013`'s existing
    exemption), unaffected by this split.

Exit condition (machine-checkable):
  - `Docs/IMPLEMENTATION_NOTES.md` no longer exists.
  - `Docs/implementation-notes/{database,pipeline-executor,backend-services,frontend,tooling-infra,README}.md`
    all exist.
  - Every `## T-###`/`## G-###` heading present in the pre-move file (diff
    against `develop`'s copy) appears in exactly one of the five topic
    files post-move — no heading dropped, none duplicated across two
    files. Verify by extracting both heading sets and diffing them.
  - `README.md`'s index table lists every `T-###`/`G-###` id from the
    pre-move file, each pointing at the topic file it actually landed in.
  - `README.md`'s purpose blurb no longer contains the phrase "at the
    start of every session."
  - `grep -r "Docs/IMPLEMENTATION_NOTES.md" .claude/skills/archive-implementation-notes/SKILL.md`
    returns nothing; the skill instead names the `Docs/implementation-notes/`
    directory or its five files.
  - all tests green, typecheck clean, lint clean (no application code
    touched — confirms no regression).

Iteration cap: 2 distinct approaches on any single failure, then Blocked Protocol

Definition of done includes: checkbox flipped in Docs/milestones/MILESTONES_V1_MCP.md,
  IMPLEMENTATION_NOTES.md updated if any non-obvious decision was made,
  a CHANGELOG.md entry under [Unreleased], morning report written.

## Plan

**Goal:** Someone looking for an implementation note opens a short file on that topic instead of a 1,000-line one.

What changed since this ticket was written: the archive skill is now `.claude/commands/archive-implementation-notes.md`, and newer notes live one per ticket in `Docs/implementation-notes.d/`, which stays as it is.

**Steps:**
  1. Move the entries with a throwaway script outside the repo, not by hand: split `Docs/IMPLEMENTATION_NOTES.md` at each `## ` line outside a code fence, append each block unchanged to its topic file in the original order, and give each file a title and a one-line purpose. The file is about 70,000 tokens, so don't read it whole: use the placement below, and open an entry only if its heading leaves you in doubt. If the content clearly disagrees with the placement, follow the content and say so in the PR. — `Docs/implementation-notes/`
  2. Prove the move: the sorted list of `## ` headings and the bytes of every block match before and after, each block appearing once. Paste the output in the PR.
  3. Write the README: the purpose blurb from Scope, the archive's location, that new notes go in `Docs/implementation-notes.d/`, and an index from every id to its file (headings without an id by title). — `Docs/implementation-notes/README.md`
  4. Delete `Docs/IMPLEMENTATION_NOTES.md`.
  5. Point the living instructions at the new folder, path only: the archive command, the two lookup mentions and the "Don't add to" line in `AGENTS.md`, the search in `REVIEW.md`, the bullets and step in `Docs/README.md`, the reading step in `Docs/DEVELOPMENT_GUIDE.md`, and the lookup in `Docs/implementation-notes.d/README.md`. State there that an old `IMPLEMENTATION_NOTES.md § T-###` citation resolves through the new README until T-181 rewrites them. Leave every `§` citation for T-181, and the CI files too.

**Placement** (anything not listed: decide by content):
  - `database.md`: Database Migrations, Database, Session notes (T-012), G-008, T-071, T-027, T-060, T-099, T-156, T-098, G-018, T-154, T-171, G-003, T-053, T-108
  - `frontend.md`: T-058, T-057, T-057a, T-158, G-043
  - `backend-services.md`: G-024, T-083, T-081, T-079, T-042, T-068, T-064, T-078, T-075, T-076, T-080, G-021, T-101, G-023, T-118, G-025, T-054, T-141, T-059, T-143, G-032, T-152, the validators barrel guard, G-031, T-157, G-047, G-048, T-163, T-164, G-033, G-036, G-037, G-038, G-039, G-053, T-173, T-174, G-041, T-183, T-211
  - `tooling-infra.md`: Tooling, TypeScript & Module Resolution, T-048, T-086, T-145, T-120, T-114, T-121, T-123, T-138, T-128, T-125, T-103
  - `pipeline-executor.md`: Agentic pipeline, Executor bootstrap, the `session-start.sh` split, G-040, T-213, T-055, T-132, T-084, G-020, G-010, T-041, T-046, G-011, T-069, T-070, T-087, T-073, T-110, T-116, T-095, T-127, G-035 / T-130, G-035, T-105, T-104, T-111, T-112, T-147, G-026, T-115, T-109, T-131, G-029, G-028, T-140, T-179, G-027, T-192, T-209, T-193, T-208, T-210

**Reuse map:**
  - README shape → `Docs/implementation-notes.d/README.md`

**New abstractions allowed:** none

**Files in scope:**
  - Docs/IMPLEMENTATION_NOTES.md
  - Docs/implementation-notes/*.md
  - Docs/implementation-notes.d/README.md
  - Docs/README.md
  - Docs/DEVELOPMENT_GUIDE.md
  - AGENTS.md
  - REVIEW.md
  - .claude/commands/archive-implementation-notes.md

**Tests:** None to write (docs only). The heading and block comparison in step 2, the ticket's Exit condition checks, and the existing `packages/ci` tests pass.

**Risk:** escalate — edits `AGENTS.md` and a command file, which are on the must-approve list

**Agent:** Sonnet
