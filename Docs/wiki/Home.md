# QuestLog wiki

QuestLog is a single-user AI campaign manager for tabletop RPG DMs. A page here covers one area or concept and says what is true now, and why.

These pages are written in the repository under `Docs/wiki/` and copied here. Edits made on GitHub are overwritten: see [Page format](Page-format).

## Pipeline: how tickets are picked up, checked, reviewed and merged

- [Night shift](Night-shift): the shift, its limits and how it picks tickets
- [Tickets and gates](Tickets-and-gates): GitHub issues and committed plans
- [Review and merging](Review-and-merging): the merge script, the dev watch and what waits for Alex
- [CI checks](CI-checks): the guards, changelog, notes and wiki
- [Reports and the Sunday audit](Reports-and-audit)

## Backend: the API, its services and the MCP tools

- [MCP tools](MCP-tools): descriptions, schemas, preview and confirm, scoping and the contract
- [Entities](Entities): seeding, extraction, name matching, DM notes and the party
- [Lore and corrections](Lore-and-corrections): corrections, contradiction checks and uploaded files
- [Encounters and items](Encounters-and-items): encounters, combat, stat blocks and inventory
- [Backend packages](Backend-packages): what each package is for and how it starts
- [Website sign-in](Website-sign-in): sessions, serving the site and the OAuth check
- [Board and observability](Board-and-observability): the store of run figures, and the retired dashboard

## Database: the schema, search and tests

- [Database and migrations](Database-and-migrations): the driver, migrations, indexes and write requests
- [Lore search](Lore-search): search by meaning and by wording, and their indexes
- [Test databases](Test-databases): one per package and worktree, and cleaning up between tests

## Areas with older notes

The pages above don't yet cover the older pipeline notes. Until an area has its pages, its notes are in the repository:

| Area | Notes |
| --- | --- |
| Pipeline, older notes not yet in the pages above | `Docs/implementation-notes/pipeline-executor.md` |
| Web apps | `Docs/implementation-notes/frontend.md` |
| Build, TypeScript, tests, CI and session setup | `Docs/implementation-notes/tooling-infra.md` |

Newer notes are one file per ticket in `Docs/implementation-notes.d/`, so search both folders. Retired notes are in `Docs/IMPLEMENTATION_NOTES_ARCHIVE.md`.
