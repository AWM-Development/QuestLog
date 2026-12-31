# Lore search

A lore question is answered by two searches over the campaign's chunks: one by meaning, using embeddings, and one by wording, using trigrams. `context.service.ts` merges them, and a chunk found by both ranks higher. Both read only the asked campaign's chunks and skip superseded ones. Names of entities are matched separately, also by trigram.

## Search by meaning

`search.service.ts` embeds the question and orders chunks by cosine distance (`<=>`). The score is 1 minus the distance. `chunks.embedding` has an HNSW index for this (`T-016`).

An HNSW index is approximate, and the campaign filter is applied to what it returns. By default the scan stops after a fixed number of candidates (`hnsw.ef_search`), so a campaign that is a small part of the table could get fewer results than asked for, or different ones each time. The search therefore sets `hnsw.iterative_scan = 'relaxed_order'` for its own transaction, and the scan carries on until enough rows pass the filter (`T-097`).

- That mode can return rows slightly out of order, so the service sorts them by score again.
- The value is written into the statement, because `SET` takes no parameters.
- It needs pgvector 0.8. Local development uses 0.8.5, and cloud setup builds the same version.

One limit remains. An iterative scan still stops at `hnsw.max_scan_tuples` (20,000 by default, left as it is), so a campaign that is a very small share of a much larger table could again get too few rows.

Postgres does not always choose this index. For a small campaign it can read the campaign's rows through the campaign index and sort them exactly, which is complete by construction. A test of the vector index has to check with `EXPLAIN` that it was used.

## Search by wording

The keyword search compares the question with chunk text using `similarity`. It filters with the `%` operator, which can use the trigram index on `chunks.content` (`T-015`), where the function call alone never could. The threshold is set for that one transaction. `%` also accepts a score equal to the threshold, so a strict comparison is kept beside it.

## Entity names

The candidates for a name come from `word_similarity(name, text) > 0.15`, a deliberately low bar that later steps narrow (see [Entities](Entities)).

This filter does not use the trigram index on entity names, and it can't (`T-012`). `word_similarity` is not symmetric: the short string goes first and the long one second. The only form the index serves is `name %> text`, but with the column on the left it asks the reverse question. A name quoted exactly inside a session log of about 1,900 characters scores 1.0 one way and 0.029 the other, which is under the threshold, so the match would be lost without any error.

Before making a trigram filter indexable, check which argument is the column and whether that matches which string is short.

## Campaign indexes

Tables with a `campaign_id` have a btree index on it (`T-014`). A test in `packages/core/src/db/schema/schema.test.ts` checks a hand-written list of them, which leaves out `party_memberships` and `chunk_corrections`. Campaign data is read one campaign at a time, so without one each query would read the whole table to find one campaign's rows. The indexes are also why the name filter above is cheap enough: it runs over one campaign's entities only.

## Why campaign filtering matters here

A campaign's lore must never appear in another's answer, so every search takes a campaign id and filters on it in the query itself, not afterwards in code. The vector index is where that costs something, because the filter and the index work against each other. That is the reason for the iterative scan above, and for keeping its remaining limit written down.
