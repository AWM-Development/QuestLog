# Lore and corrections

Ingested text is split into passages, called chunks, and embedded. Searches combine meaning and keywords over a campaign's chunks that are not superseded. Both halves of the search take that condition from one place, `liveCampaignChunks`, so they can't drift apart.

## Correcting lore

`correct_lore` previews a correction and `confirm_correct_lore` applies it (`T-075`, `T-076`, `G-014`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-014-lore-correction-supersession-design.md)). The call names exactly one of:

- `sourceId`: every live chunk of that source is superseded.
- `chunkIds`: those chunks are superseded.
- `entityId`: nothing is superseded, the text is only added.

On confirm, in one transaction, the correction is embedded as new chunks, the targets are marked superseded and the event is recorded. A correction may belong to neither a source nor a session. The chunk type allows that case explicitly, so every other writer still has to name one.

## History

Each correction is kept in `chunk_corrections` with its text and the old and new chunk ids, so that what was believed before can be recovered (`G-025`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-025-superseded-lore-history-visibility.md)). `get_chunk_history` reads it. It is for audit, when the user asks, not something the model brings up.

## Questions limited to one source

`query_lore` takes a `sourceId` (`T-151`). It limits the lore passages only: the entity section still covers the whole campaign, and the tool description says so. A source from another campaign matches nothing and is not an error.

A correction made with `chunkIds` alone belongs to no source, so a source-limited question misses it, while the chunks it replaced are gone from that source too. `T-782` ([issue](https://github.com/AWM-Development/QuestLog/issues/782)) is the open fix.

## Contradiction checks

`G-031` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-031-continuity-inconsistency-detection.md)) asked for contradictions to be found without being asked for (`T-163`, `T-164`). The known entities mentioned in a text are matched. For each, the description and up to five chunks that mention the name by plain text are gathered, and one model call compares them all with the text. Results below a confidence of 0.6 are dropped, and so are ids the model was not given. A direct lookup was chosen over embedding search because it only asks whether a chunk mentions the entity.

It runs inside `ingest_text`, where a failure gives an empty list, and on demand as `detect_contradictions`: for one source, one session, or else the latest of each. A pasted source not yet processed is read from the text stored when it was created. Nothing is changed by the check. A real contradiction is fixed with `correct_lore`.

## The structured model call

Features that need a model's answer as data use `callClaudeStructured` in `llm.service.ts` (`T-118`). The model is forced to answer through one tool shaped by a JSON schema, so the reply is already parsed. A reply without it, or one that isn't an object, throws. It takes a JSON schema rather than a Zod one, and there is no conversation history.

Extraction of [entity candidates](Entities), contradiction checks and [encounter generation](Encounters-and-items) use it. Its token use is returned but not recorded in the cost figures, because no chat message exists to attach it to. Reuse this call for a new feature, so that there stays one client per vendor (`G-021`).

## Uploaded files

Services store original files through a `StorageProvider`, named by campaign and source id (note `g-773`). `createStorageFromEnv` picks it for the server, the import worker and `mcp-stdio` (`T-845`). With `BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` all set, files go to that S3-compatible bucket and outlive a deploy. With none set, they go to a local folder, which a deploy of an app with no volume deletes. With only some set, the process refuses to start, so a mistake in the settings can't silently send files to the folder. A shell that exports only the two `AWS_*` keys, as a cloud session does, counts as partly set, so the tests and local start checks set all four to empty. Text already read from a file stays in the database with its chunks either way.

`G-773` ([issue](https://github.com/AWM-Development/QuestLog/issues/773)) chose Tigris object storage, created through Fly, with one private bucket for dev and one for prod; `Docs/DEPLOY_SETUP_CHECKLIST.md` has the steps. `T-846` is still to come: it finishes uploads that a deploy interrupted. The buckets have no snapshots, so a deleted file can't be recovered.

`delete_source` removes a source, its chunks and its file for good, after a preview (`G-045`, [resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-045-delete-source-tool-design.md)).

## Duplicate text

`G-046` ([resolution](https://github.com/AWM-Development/QuestLog/blob/develop/Docs/tickets/gated/resolved/G-046-ingest-text-idempotency-key-strategy.md)) decided that the server recognizes text a campaign already holds. It is not built yet (`T-226`).

## Measuring answers

`G-874` (note `g-874`, [issue](https://github.com/AWM-Development/QuestLog/issues/874)) decided that Python measures `query_lore` answers in `evals/`, through MCP only, and that campaign memory waits for that baseline. It is not built yet.
