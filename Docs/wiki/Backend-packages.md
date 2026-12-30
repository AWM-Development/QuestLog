# Backend packages

## What is where

| Place | Holds |
| --- | --- |
| `apps/server` | the API: routers, sign-in, OAuth, uploads and `/mcp` over HTTP |
| `apps/mcp-stdio` | the local stdio server, a thin binary around `packages/mcp` |
| `packages/core` | the database schema and migrations, services and shared errors |
| `packages/mcp` | the [MCP tools](MCP-tools) |
| `packages/shared` | Zod validators, types and constants used across apps |
| `packages/observability` | the separate store for figures about ticket runs |
| `packages/ci` | the pipeline's guards and scripts, which product code can't import |

The split of the old server into `core` and `mcp` (`T-042`) followed `T-028`. The HTTP transport needed the server to serve the same tools as the stdio app, without the server importing from itself or an app depending on an app. Routers stay thin and business logic sits in services.

A test belongs where its dependencies allow. The end to end search test drives the real upload route, so it lives in `apps/server`, although what it tests is in `core`: otherwise `core` would depend on the server.

## Services and errors

A service takes the database as its first argument instead of importing a shared one, so a test can pass its own. It throws typed errors from `packages/core/src/lib/errors.ts`, which each surface maps for itself: the tRPC routers to HTTP-like codes, the MCP tools to [error results](MCP-tools). The same rule covers outside services: the embedding and model clients can be replaced in a test, and ordinary tests never call the real ones.

Each package that tests against a database has its own, because test tasks of different packages run side by side and empty the tables they use. An earlier ordering between those tasks (`T-042`) has been removed in favour of that.

## Export paths

`core`, `mcp` and `shared` are consumed as TypeScript source, with `"./*": "./src/*"` in `exports`. Adding `.ts` to that pattern breaks at run time, because imports end in `.js`, while the typecheck still passes (`T-042`). An export pattern nothing uses has not been tested.

Each package declares what its own tests load or mock, even when its source doesn't import it. Otherwise a mock can silently replace a different copy of a library from the one in use.

The migrations folder is found relative to `migrate.ts` itself, not the working directory, so that it works both from source and when bundled. The Dockerfile copies the SQL files to match.

## The validators barrel

`packages/shared/src/validators/index.ts` lists what it re-exports by name (`T-152`). A validator left off the list arrives as `undefined`, with no error from the typecheck or the import. As an MCP input schema that means "no arguments", so every argument is dropped. A test in `packages/mcp` scans for exported constants missing from the list. It doesn't check types.

## Starting the stdio server

A bad `DATABASE_URL` fails when the database module is first loaded, so `main.ts` imports it dynamically, inside its own `try` (`T-141`). A failed start says which step failed, on standard error, and exits 1.

The start check compares real paths (`T-259`). `import.meta.url` is percent-encoded with symlinks resolved and the script argument is neither, so comparing the two strings made the server exit silently for some paths. Its test builds the bundle into a temporary folder.

## Which commit is running

`/health` answers with the commit the server was built from (`T-228`). Fly offers no commit variable to a build, so `.dockerignore` lets `.git/HEAD`, `refs` and `packed-refs` through and the build script reads them, without a git binary and without `.git/config`. A `GIT_COMMIT` build argument wins when given. The value is baked into the bundle, not read from the machine. A missing value and `unknown` are treated alike, so an older deploy doesn't stall the check that waits for the new one.
