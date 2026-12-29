# QuestLog wiki

QuestLog is a single-user AI campaign manager for tabletop RPG DMs. A page here covers one area or concept and says what is true now, and why.

These pages are written in the repository under `Docs/wiki/` and copied here. Edits made on GitHub are overwritten: see [Page format](Page-format).

## Pipeline: how tickets are picked up, checked, reviewed and merged

- [Night shift](Night-shift): the shift, its limits and how it picks tickets
- [Tickets and gates](Tickets-and-gates): GitHub issues, committed plans and the board
- [Review and merging](Review-and-merging): the merge script, the dev watch and what waits for Alex
- [CI checks](CI-checks): the guards, changelog, notes and wiki
- [Reports and the Sunday audit](Reports-and-audit)

## Areas with older notes

The pages above don't yet cover the older pipeline notes. Until an area has its pages, its notes are in the repository:

| Area | Notes |
| --- | --- |
| Database: schema, migrations, search, test databases | `Docs/implementation-notes/database.md` |
| Pipeline, older notes not yet in the pages above | `Docs/implementation-notes/pipeline-executor.md` |
| Backend services, shared packages and MCP tools | `Docs/implementation-notes/backend-services.md` |
| Web apps | `Docs/implementation-notes/frontend.md` |
| Build, TypeScript, tests, CI and session setup | `Docs/implementation-notes/tooling-infra.md` |

Newer notes are one file per ticket in `Docs/implementation-notes.d/`, so search both folders. Retired notes are in `Docs/IMPLEMENTATION_NOTES_ARCHIVE.md`.
