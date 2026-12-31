# Board and observability

The observability dashboard showed a ticket board and figures about ticket runs. Alex retired it in `G-051` ([issue](https://github.com/AWM-Development/QuestLog/issues/663)), and `T-946` removed the app and the server code only it used: the `board`, `comment` and `observability` routers. The API now reads nothing from the store below.

## The observability store

`G-003` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-003-observability-data-storage-location.md)) put these figures in a separate Neon branch of the same project, with their own package, schema, migrations and connection in `packages/observability`. They describe the pipeline, not a campaign, and this way the store could later be taken out and reused.

Its command line tool reads a ticket's usage file and report and writes them, and can safely be run again on the same pair (`T-053`). The package checks its database URL with its own copy of a short check, because importing the one in `core` would also open `core`'s connection.

A run's `runner` may be empty in the schema. Ingestion writes `claude-code` when the usage file names none, so that a database default can't hide an adapter that forgot to set it (`T-108`).

## What is recorded

The store holds a run for each ingested ticket, with its token counts, its cost and its reports. `packages/observability` writes them with its `ingest` and `sync-diff-stats` commands. The comments table (`T-059`) and the data already in Neon remain, but no code reads or writes comments.

## Test databases

`questlog_test_server_observability` was the server's own copy of this schema (`T-205`). Provisioning still creates it, but no test uses it. `packages/observability` tests against `questlog_test_observability`. See [Test databases](Test-databases).
