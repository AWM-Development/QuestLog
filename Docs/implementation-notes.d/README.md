# Implementation note fragments

Only for an area with no page in `Docs/wiki/` yet (`AGENTS.md` § "Wrap-up files").

One file per ticket, `T-###.md`, or `<short-slug>.md` for work without a ticket, headed `## T-### — title (YYYY-MM-DD)` (the slug in place of the ticket id). Don't append to the topic files in `Docs/implementation-notes/`; edit a note where it already is.

Notes are never folded into the topic files. To look one up, search both places:

```bash
grep -rn "T-###" Docs/implementation-notes/ Docs/implementation-notes.d/
```

An old `IMPLEMENTATION_NOTES.md § T-###` citation resolves through [`Docs/implementation-notes/README.md`](../implementation-notes/README.md) until T-181 rewrites them.
