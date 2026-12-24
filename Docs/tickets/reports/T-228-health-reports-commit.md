# T-228 — The health check says which commit is running

**Outcome:** shipped
**Branch:** feat/m-autopilot/t-228-health-reports-commit
**Diff:** 20 files
**Complexity tier:** S
**Strategy-gate flag:** no

## What shipped

`/health` returns the commit the image was built from, or `"unknown"`. The smoke test waits for the pushed commit before testing, so it can't pass against old code.

## Test evidence

After merging `develop`:

```
✓ pnpm lint        Tasks: 9 successful, 9 total
✓ pnpm typecheck   Tasks: 9 successful, 9 total
✓ pnpm build       Tasks: 4 successful, 4 total
✓ pnpm test        Tasks: 8 successful, 8 total
@questlog/observability:test:       Tests  55 passed (55)
@questlog/mcp:test:       Tests  187 passed (187)
@questlog/mcp-stdio:test:       Tests  5 passed (5)
@questlog/observability-dashboard:test:       Tests  77 passed (77)
@questlog/web:test:       Tests  262 passed (262)
@questlog/server:test:       Tests  228 passed (228)
@questlog/core:test:       Tests  718 passed (718)
@questlog/ci:test:       Tests  738 passed (738)
```

Red first: `GET /health` returned `{status:'ok'}` with no `commit` (3 failing), the two new modules didn't exist, and watch-dev kept polling on `"unknown"` (1 failing).

Docker, built locally (images removed):

```
plain clone, no argument   {"status":"ok","commit":"f2d3bf31db63301a1002c51e985209b8efabdbac"}
worktree, no argument      {"status":"ok","commit":"unknown"}
worktree, --build-arg      {"status":"ok","commit":"f2d3bf31db63301a1002c51e985209b8efabdbac"}
.git in the build context  HEAD, packed-refs, refs
```

## How Fly can pass the commit

- https://docs.fly.io/reference/configuration: "You can pass build-time arguments to both Dockerfile and Buildpack builds using the `[build.args]` sub-section" and build arguments "are *not available* in the runtime container."
- https://docs.fly.io/machines/runtime-environment lists no commit variable.
- The docs index (https://docs.fly.io/_llms/fly-docs/fly-docs.txt) showed no page on the dashboard's GitHub deploys, so whether its build context has `.git` is unverified.

## Exit condition check

- Field present and `unknown`: `apps/server/src/server.test.ts`.
- The wait fails clearly: `packages/ci/src/wait-for-deploy.test.ts`, "fails after 10 minutes on an old commit".
- Not run: the workflow itself on GitHub (it triggers on pushes to `develop` and `main`). `actionlint` passes.

## Reviewer verdict

Pending: reviewed on the PR

## Efficiency notes

Usage and cost capture skipped. 1 retry: `mechanical_lint_typecheck` (a test fake's type and an import's format).

## Anything Alex must decide

- After the next automatic dev deploy, check `curl https://questlog-dev.fly.dev/health`. If `commit` is `"unknown"`, Fly's builder has no `.git`; the alternative is deploying from GitHub Actions with `--build-arg GIT_COMMIT`. Checklist § 3.2.
- A manual `fly deploy` with uncommitted changes reports the checked-out commit.
