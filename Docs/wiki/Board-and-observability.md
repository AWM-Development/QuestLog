# Board and observability

These are the API's read paths about QuestLog's own development: the ticket board and the figures about ticket runs. The observability dashboard shows them. `T-946` ([issue](https://github.com/AWM-Development/QuestLog/issues/946)) is an open ticket to remove that dashboard.

## The board's reads

`board.list` returns a card per ticket with a status (`T-157`). The design is `G-043` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-043-ticket-board-visual-design.md)).

It reads live from GitHub. `budget.json` on `develop` says where tickets are: issues, or files under `Docs/tickets/` (see [Tickets and gates](Tickets-and-gates) for what a card takes from an issue). Only the ticket author's issues become cards, since anyone can open an issue on a public repository.

- Answers are cached for about a minute. The cache is made by a factory, not held in the module, so that one test's data can't appear fresh to the next.
- GitHub is reached through the `gh` command line tool, with a runner that tests replace. The same few lines exist in the observability package, which `core` does not depend on. The server's Docker image does not install `gh`.

With issues as the source, a closed issue is Done. An open one takes its column from its status label: ready is Queue, and no label is Backlog. A ready ticket with an open blocker is shown in Backlog with the blocker named. The blocker counts whoever opened it, but only the ticket author's title is trusted to name it.

## Moving cards

`G-047` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-047-ticket-board-writable-move-actions.md)) decided that the board may move a card between Backlog, Queue and Blocked only, after an inline confirm. Gated, In progress and Done reflect real gate and executor state that a click can't make true.

It is not built. The board only reads. The decision predates tickets as issues and speaks of moving files.

## Milestone status

`G-048` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-048-board-milestone-aware-done-filter-and-search.md)) decided that a milestone's status is worked out from the real statuses of its tickets, never from the checkboxes in the milestone document, which a person can forget to tick. Only the milestone's name comes from the document. It is not built.

## Comments

Comments on a ticket are stored in the observability database, which is separate from campaign data (`T-059`, `G-003`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-003-observability-data-storage-location.md)).

The server's entry point loads that connection lazily. The package throws on import when `OBSERVABILITY_DATABASE_URL` is unset, and that must not stop the whole API from starting. Without it the server logs a warning, and the comment calls fail with a message that names the missing setting. The connection is optional in the request context, so that tests of other routes need not supply one. The deploy checklist doesn't list the setting.

## The observability store

`G-003` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-003-observability-data-storage-location.md)) put these figures in a separate Neon branch of the same project, with their own package, schema, migrations and connection in `packages/observability`. They describe the pipeline, not a campaign, and this way the store could later be taken out and reused.

Its command line tool reads a ticket's usage file and report and writes them, and can safely be run again on the same pair (`T-053`). The package checks its database URL with its own copy of a short check, because importing the one in `core` would also open `core`'s connection.

A run's `runner` may be empty in the schema. Ingestion writes `claude-code` when the usage file names none, so that a database default can't hide an adapter that forgot to set it (`T-108`).

## Observability endpoints

Three reads exist (`T-054`): one ticket's run with its reports, trends over a date range, and a paged feed of reports, newest first.

- A ticket that was never ingested is `NOT_FOUND`, like any other lookup by id, not an empty result.
- Trends leave out empty runs unless asked to include them. There is no filter for manual inspection: that column was removed as unreliable.
- These reads use their own connection in `apps/server`, which falls back to a local database when the setting is unset, for the same reason as above. It connects only on the first query.

The router's tests replace the service, because the router holds no logic. The queries are tested against a real database in `packages/observability`.

## Test databases

`apps/server` has its own copy of the observability database, `questlog_test_server_observability`, apart from the `questlog_test_observability` that `packages/observability` uses (`T-205`). So neither package's tests can empty the other's tables, and the two can run together. A server test that needs this store opens the server's copy. How test databases are set up is in [Test databases](Test-databases).
