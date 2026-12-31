# Test databases

Tests run against a real Postgres, on the same machine as the tests. Only external services are stubbed.

## A database per package

Each package that touches the database has its own, so that Turbo can run their tests at the same time with no order between them (`G-008`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-008-test-database-topology-uniform-vs-hybrid.md); `T-071`).

| Database | Used by |
| --- | --- |
| `questlog_test_core` | `packages/core` |
| `questlog_test_server` | `apps/server` |
| `questlog_test_mcp` | `packages/mcp` and `apps/mcp-stdio` |
| `questlog_test_observability` | `packages/observability` |
| `questlog_test_server_observability` | `apps/server`, for the observability schema |

Suites that shared a database raced each other, and were split apart one at a time: the MCP tests (`T-026`), their end-to-end tier (`T-027`), then `core` and `server`, which had relied on an ordering rule in `turbo.json` (`T-071`). The two MCP packages still share one.

The names, and which migration command each takes, are listed once, in `scripts/test-db-names.sh` (`T-043`). Provisioning loops over that list.

## Local Postgres only

The test setup empties tables, so `assertLocalDatabaseUrl` refuses any host but `localhost` and `127.0.0.1` (`T-025`). A hosted development branch and a production one can't be told apart by hostname, so a hosted database is refused altogether.

`G-018` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-018-remote-sandbox-db-provisioning-strategy.md)) decided that cloud sessions keep a local, natively installed Postgres, and rejected a hosted one because it would weaken that guard. Provisioning ends by checking that each database exists, has its extensions and has as many migrations applied as the journal lists, and fails with the first thing missing (`T-098`).

## Keeping worktrees apart

The tests get their connection string from `testDbUrl()`, which works it out from the current directory, so a test run started by hand reaches the right place with nothing to export (`T-154`).

- **Locally**, each worktree has its own Postgres container, on a port hashed from the worktree's name. A separate container means restarting one doesn't take the others down. A port collision stops provisioning with a message.
- **In a cloud session** there is one Postgres on port 5433, so a worktree's test databases get a `_lane_<hash>` suffix instead (`T-205`). Development databases stay shared.

`QUESTLOG_PG_PORT` overrides the port the tests connect to. Local worktree provisioning ignores it and starts the container on the hashed port, so setting it there points the tests away from that container. `turbo.json` passes it and `CLAUDE_CODE_REMOTE` through to tests, since Turbo drops variables it doesn't list (`T-099`). The same rules are written again in bash in `test-db-names.sh`: change both together.

After `git worktree add` and `pnpm install`, `scripts/provision-lane-db.sh` creates and migrates the worktree's databases. `scripts/reap-worktree.sh` removes them.

## Cleaning up between tests

A run starts by emptying the application tables listed in `global-setup.ts`, which clears what a crashed run left. It does not migrate. It reads the database URL from Vitest's own configuration, which is not yet in the environment at that point.

`rule_sets` is not on that list. Its `homebrew` row comes from a migration, which does not run again, so the setup deletes every other rule set and keeps that one (`T-852`).

After that a test keeps to its own campaign, and undoes its work one of two ways:

- `BEGIN` before and `ROLLBACK` after, only when the code under test opens no transaction of its own.
- `deleteCampaignTree()` otherwise.

The two don't mix. Inside a raw `BEGIN`, the service's `db.transaction()` does not nest: its `COMMIT` commits the outer transaction, and the later `ROLLBACK` silently does nothing, leaving rows that fail some other test. This can be conditional: `entityService.create` and `update` open a transaction only for some inputs, such as the two-way link between an NPC and a monster (`T-171`; `G-036`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-036-stat-block-template-system.md)).

Test files get their connection from `createTestDb()`. It takes `max` for tests that need several connections, and also returns the raw client (`T-009`).

## The truncation tests

The tests of the emptying step lock every listed table, so that no other test can add a row half way through (`T-060`). Tables are locked parent first, the order the other tests take them in; the reverse deadlocked. Deadlocks still happened between files, so `global-setup.test.ts` is a Vitest project of its own that runs before the rest (`T-099`; `G-019`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-019-core-test-deadlock-under-parallel-vitest.md)).

## Migrating by hand

Set both `DATABASE_URL` and `OBSERVABILITY_DATABASE_URL` to the target. The observability migration prefers the second and reads `.env` for anything not already set, so setting only the first can migrate whatever `.env` names. Unsetting the second doesn't help, for the same reason. The provisioning scripts set both (`T-156`).
