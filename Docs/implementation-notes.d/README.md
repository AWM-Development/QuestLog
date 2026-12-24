# Implementation note fragments

One file per ticket, `T-###.md`, or `<short-slug>.md` for work without a ticket, headed `## T-### — title (YYYY-MM-DD)` (the slug in place of the ticket id). Don't append to `Docs/IMPLEMENTATION_NOTES.md`; edit a note where it already is.

Notes are never folded into the shared file. To look one up, search both places:

```bash
grep -rn "T-###" Docs/IMPLEMENTATION_NOTES.md Docs/implementation-notes.d/
```
