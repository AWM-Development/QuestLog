# Database and migrations

QuestLog keeps campaign data in one Postgres database with two extensions: `vector` for embeddings and `pg_trgm` for text that is close but not equal. The schema, the migrations and the services that query them are in `packages/core`. Figures about QuestLog's own development are kept apart, in [the observability store](Board-and-observability).

## Driver

Drizzle runs on postgres.js, through `drizzle-orm/postgres-js`. postgres.js is written for ES modules, which `pg` (node-postgres) is not.

The shared connection is opened when `packages/core/src/db/index.ts` is imported. It checks `DATABASE_URL` first, so that a missing or malformed value fails with a message naming the setting rather than an "Invalid URL" from inside Node.

## Journaled migrations, never push

The schema is declared in `packages/core/src/db/schema/tables.ts`. Every change to it is a generated migration, listed in the journal under `packages/core/src/db/migrations/meta`. `pnpm --filter @questlog/server db:migrate` creates the two extensions if they are missing, then applies what the journal lists and nothing else.

`drizzle-kit push` edits a live schema without writing the journal, so it must not be used, although `apps/server` still has a `db:push` script. Mixing the two once left a migration file and a column change that never ran in CI, while tests passed on the machine that had pushed. If a push does happen, run `db:generate` at once and commit the SQL file and the journal entry. A CI check fails a pull request that changes a schema folder without adding a migration.

## Declare every index in the schema

An index written only as SQL in a migration is unknown to the next `drizzle-kit generate`, which may then emit a `DROP INDEX` for it (`T-002`). That nearly removed the trigram index on entity names. So every index is declared in `tables.ts`, including the trigram and vector ones. [Lore search](Lore-search) says which searches use them.

## Vector size

`chunks.embedding` is `vector(1024)`, the size the Voyage model (`voyage-4-lite`) returns. Drizzle has no vector column of its own here, so `tables.ts` defines one. pgvector can't resize a column in place: a different size needs a migration that drops the column and creates it again, and every chunk must then be embedded again.

## Rules library

`rule_sets`, `rule_entries` and `rule_entry_links` hold rules, spells, monsters and items that every campaign shares, so none has a `campaign_id` (`T-852`). `rule-library.service.ts` writes and reads them. Nothing loads, searches or exposes the library yet.

- It is separate from `entities`, `sources` and `chunks`, and lore search and name detection don't read it. Rule names such as Light, Sleep and Guard would be detected in session notes, and rules text would compete with campaign lore.
- An entry is unique on its set and key, not its name: the 2014 data has two items called Potion of Healing.
- An upsert keeps the entry's id. A changed `content_hash` clears `embedding`, so a vector never describes older text.
- The migration adds the one `homebrew` set, so it always exists.

## Imported sources

There is no job queue table. A source's `status` says what is left to do. The running server processes an uploaded file at once, and `process-imports` in `apps/server` picks up sources still pending. What processing learns goes into the source's `metadata`, not into columns of its own: the extracted text as `extractedText`, a failure as `errorReason`.

## Write requests

An MCP write that changes or removes a record takes a preview and then a confirmation, both through `write-request.service.ts` (`T-002`). So do some creations: a logged session, a generated encounter and the entities found in ingested text. Other new rows and appended notes are usually written at once, as are the quick actions such as inventory changes ([MCP tools](MCP-tools)). The service knows nothing about sessions or entities.

- A preview stores the proposed change in `write_requests` and returns the row's id as the token. It expires after 15 minutes unless the caller says otherwise.
- Confirming takes the token, the tool's name and a function that applies the change. A token from another tool is refused, with a message naming the right confirm tool (`T-231`).
- A confirmed or expired token counts as not found, so a token works once.

The token is claimed by one conditional `UPDATE` that sets `claimed_at` only if nothing has claimed or confirmed the row and it has not expired (`T-007`). Of two confirmations at once, one gets no row back and stops before applying anything. This replaced a row lock, which only worked if the caller passed a transaction, something the types could not check, and which was held for as long as the change took.

The change is then applied in its own transaction, which also sets `confirmed_at`. If it throws, the claim is cleared and the same token can be tried again.

There is no separate audit table: a row with `confirmed_at` set is the record of what changed, when, and through which tool. Nothing removes expired rows.
