# T-981 — A failed replace deletes the old source anyway

**Outcome:** shipped
**Branch:** fix/m-bug/t-981-failed-replace-keeps-source
**Diff:** 4 files (hook, new hook test, changelog, this report)
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

"Replace" for a duplicate file deletes the old source only after the new upload succeeds. A refused upload or a network error leaves the old source, and the queue item shows the error.

## Test evidence

Red, before the change (`npx vitest run src/features/sources/hooks/useFileUpload.test.ts`):

```
 FAIL  src/features/sources/hooks/useFileUpload.test.ts > useFileUpload replace > keeps the old source when the upload is refused
 FAIL  src/features/sources/hooks/useFileUpload.test.ts > useFileUpload replace > keeps the old source when the network fails
      Tests  2 failed | 1 passed (3)
```

Green (`npx vitest run` in `apps/web`):

```
 Test Files  49 passed (49)
      Tests  333 passed (333)
```

`pnpm lint`, `pnpm typecheck` and `pnpm build`:

```
 Tasks:    10 successful, 10 total
 Tasks:    10 successful, 10 total
 Tasks:    4 successful, 4 total
```

`pnpm --filter @questlog/web test:ui`:

```
  35 passed (1.3m)
```

## Exit condition check

- Refused upload (500) and network error: `source.delete` not called and the item shows the error, in `useFileUpload.test.ts`.
- Successful upload: `source.delete` called once with the old source's id, same file.
- Tests, typecheck, lint: above.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Plan was accurate; no extra context needed.

**Retry log:** 0 retries.

## Anything Alex must decide

No `*.e2e.ts` check was added for the changed behaviour: the plan's Files in scope allows only the hook and its test. The existing UI tests were run and pass.
