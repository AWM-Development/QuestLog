<!-- quality-audit
{
	"finishedAt": "2026-12-31T16:02:25Z",
	"start": "12271a7b51ebb6b35160602ab165de39983feccb",
	"end": "d9b4a927713e76622e38608a73290bcb900a43cd",
	"filed": [
		"T-1025",
		"T-1026",
		"T-1027",
		"T-1028",
		"T-1029",
		"T-1030",
		"T-1031",
		"T-1032",
		"T-1033",
		"T-1034",
		"T-1035",
		"T-1036",
		"T-1037",
		"T-1038",
		"T-1039",
		"T-1040",
		"T-1074",
		"T-1075"
	],
	"flaky": [
		"importService processPendingSources drains the queue"
	],
	"slower": null,
	"unfinished": [
		"simplify"
	]
}
-->

# Quality audit — 2026-12-31

**Range:** `12271a7b51ebb6b35160602ab165de39983feccb` to `d9b4a927713e76622e38608a73290bcb900a43cd` (561 commits, from the drift audit of 2026-08-06). Not a dry run. The report the state file named owed no checks.

**Result:** 18 tickets and one gate filed, all P2. One flaky test in 4,217. Performance was measured, with nothing to compare it with.

## Findings by check

Most valuable first within each check.

### Simplify

Four directories were done, the most changed first: `packages/core`, `packages/ci`, `packages/mcp`, `apps/web`. The fixes were tried in the audit worktree and thrown away. Each package's typecheck passed after them, with the tests named below. The one exception is `packages/ci`: its suite passed with the fixes, but the last tidy-up of `issues.test.ts` then removed a helper still in use, so that file doesn't typecheck in the saved diff.

| Finding | Filed as | Tried |
| --- | --- | --- |
| Escape doesn't close the website's dialogs (checked in Chromium) | T-1025 | no |
| Lists of sources and sessions load every full text; the sources page does so every 2 seconds during an import | T-1026 | no |
| Database and AI service failures reach the user as raw errors | T-1027 | no |
| Scanning text for known names repeats its work: 1.4 s for 500 entities and 1,500 words | T-1028 | no |
| MCP tools build the same result by hand in about 45 files; the tests of their descriptions miss new tools | T-1031 | mostly; 275 tests passed |
| Each pick makes about 150 calls to GitHub, one after the other | T-1037 | no |
| The merge check is put together by hand in three places, and `ghList` exists twice | T-1036 | partly; 1,867 tests passed |
| Entity insert, link and lookup code is repeated | T-1032 | yes; the 552 entity, inventory and shift tests passed |
| Shift limits are read in four places; an adapter remains for a cancelled runner | T-1033 | partly, as above |
| Code for tickets kept as files is still there | T-1035, after T-1034 | no |
| Two one-off scripts have done their job | T-1034 | yes |
| UI tests share their setup by copying it | T-1040 | partly; 332 unit tests passed, UI tests not run |
| Tools send Claude more text than it can use | G-1042, a decision | no |

### Patterns, rules and the areas of the T-132 audit

| Finding | Filed as |
| --- | --- |
| `append_entity_note` looks an entity up by id alone, against the MCP rule on campaign scoping | T-1030 |
| No index on `chunks.source_id` or `entities.source_id`; the index test reads a hand-written list | T-1029 |
| Three `.cursor` rule mirrors are out of date and nothing checks them | T-1039 |
| CI prepares a database for the red-check on branches where it does nothing | T-1038 |

- **Schema against migrations:** in step. `drizzle-kit check` passes and `generate` finds nothing to add, for the main and the observability schema.
- **Rules, patterns and wiki:** every file and symbol they name exists, apart from old `IMPLEMENTATION_NOTES.md` citations (T-181). The wiki pages on MCP tools, entities, encounters, lore search, CI, sign-in, databases, test databases, backend packages and reports were read, and no wrong statement was found. The pages on the night shift, review, tickets and gates, the board, and corrections were only checked for names.
- **Test hygiene:** no skipped or focused tests, apart from the end-to-end tier and one guard against recursion.
- **Tickets:** T-1011 repeats T-718. Neither was touched.

### Flaky tests

10 of 10 runs finished. No test was broken and nothing crashed.

| Test | Failed | Filed as |
| --- | --- | --- |
| `importService processPendingSources drains the queue` (`packages/core`) | 2 of 10 | T-1074 |

### Performance

No comparison: no earlier audit saved timings, so this is the first result from this kind of machine (4 cores, 16 GB, linux x64).

| What | Result |
| --- | --- |
| Build | 13.1 s (median of 3) |
| Search by meaning | 6.8 ms median, 8.4 ms at the 95th percentile |
| Search by wording | 43.1 ms median, 53.6 ms |
| Both together | 44.8 ms median, 57.2 ms |
| Slowest test | 84 s: the database check in `packages/mcp/src/server.test.ts`, which runs that package's whole suite again (T-1075) |

The load average was about 4.7 when each part started, as the test runs had just ended, so the timings may be a little high. The next slowest test takes 15 s and times things on purpose.

## Skipped

Already covered by an open ticket:

- Uploads left half processed: T-846. Uploaded files left behind by a delete: T-982. `borrow_entity` drops stat blocks: T-238.
- `query_lore` lists unrelated entities: T-989. Session logging split over two handlers: T-908.
- Applying a correction inside a tool handler: T-926 reuses that code.
- `Docs/tickets/shift-records` retyped, and the filters for owner tickets: T-959. Two test packages on one database: T-1006.
- Dead citations of `IMPLEMENTATION_NOTES.md`: T-181. The website's large bundle: T-933 removes the text editor, most of its weight. Unused color tokens: T-876.
- Anything only the observability dashboard uses: T-946.

Nothing was skipped for matching a ticket closed as not planned, or the known drift in `Docs/PATTERNS.md`.

Seen but not filed, as too small, uncertain or deliberate:

- AI answers are typed but not validated in two of three callers.
- MCP sessions over HTTP stay in memory until the client closes them or the server restarts (read, not tested).
- Text is embedded inside the transaction when a session or correction is confirmed. An old note records this as deliberate.
- `generate_encounter` loads all monsters once per creature, and `get_entity` makes three reads in turn.
- After an ended session, a failed form or upload must be sent again by hand.
- The old name guesser in `entity-candidate-detection.service.ts` is used only by tests, as the wiki says.
- Test files in `packages/ci` each build their own fake `gh` and git repository.
- Shift facts are written as sentences and parsed back by the morning report.
- `apps/server` still has the `db:push` script the database rules forbid.

## Unfinished

All the checks finished, for the directories covered. These directories got no `/simplify`, because a run does at most four. Each owes the range from `12271a7b51ebb6b35160602ab165de39983feccb`:

- `apps/observability-dashboard` (deleted on `develop` by T-946 since the end commit, so nothing is left to check)
- `apps/server`
- `packages/observability`
- `scripts`
- `packages/ui`
- `packages/shared`
- `apps/mcp-stdio`

The private security repository couldn't be read from this session, so its state is unknown.
