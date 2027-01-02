# QuestLog Deploy Setup Checklist (T-024)

**Purpose:** every step here requires Alex directly — an account, a payment method, a real secret value, or a first-time manual run. Nothing on this list is done automatically by this ticket, the nightly executor, or CI. Each step cross-references the automated artifact (by file path) it depends on or activates, so this reads as one sequence with `Docs/DEPLOY_READINESS.md`'s resolved decisions, not a disconnected TODO list.

Resolved decisions this checklist assumes (see `Docs/DEPLOY_READINESS.md` §2 for the full reasoning): **database — Neon** (one project, root branch = prod, a child branch = dev); **compute — Fly.io**, one app per environment (`questlog-dev`, `questlog-prod`), running `apps/server` only (`apps/mcp-stdio` stays local-only per §0 — stdio transport, no hosting needed); **secrets — Fly's own secret store**; **backups — Neon Free for now, upgrade to Launch before real campaign data**; **maintenance — Alex, manually, occasionally**.

---

## 1. Neon (database)

- [x] Create a new Neon project under Alex's existing org (`Docs/DEPLOY_READINESS.md` §2.1 — Alex already has a Neon account, this is a new project, not a new signup). Done — project `QuestLog` (`long-feather-38463397`), created 2026-07-22, org `Alex` (`org-tiny-bread-20248230`).
- [x] In the new project's root branch, run `CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;` (or confirm they're pre-enabled — §2.1 states both are available on every plan/PG version, but confirm directly against the real project rather than assuming). Re-verify the installed `pgvector` version is ≥ `0.8.0` at this step (§2.1 flagged this as not independently confirmed in the audit). Confirmed directly against the real project (via Neon MCP `run_sql`, not assumed): `vector 0.8.0` and `pg_trgm 1.6` both present — meets the ≥0.8.0 requirement.
- [x] Create a child branch off the root branch for dev (Neon's branching UI/CLI — child branches bill only their delta from root, §2.3). Root branch = prod, child branch = dev. Done — root branch `main` (`br-quiet-lake-ajhvskkd`, primary/default = prod) has child branch `dev` (`br-raspy-mouse-ajz204yu`).
- [x] Copy both branches' connection strings — done directly from the Neon console (Connection Details), never pasted into a chat/session log, matching the plan below. Verified correct (not swapped) indirectly: each app's migration ran against its own branch and `campaign.create`/`campaign.list` round-trips on `questlog-dev` and `questlog-prod` stayed isolated from each other (see `Docs/tickets/reports/T-025-executor-dev-only-guardrails-prod-clean-start.md` addendum).

  Note: at project-creation time neither branch had a `questlog` database or any application tables (`get_database_tables` returned empty on `main`) — expected, not a gap. Schema is created by migrations (`release_command: node dist/db/migrate.js` — path fixed by [PR #73](https://github.com/AWM-Development/QuestLog/pull/73), see that PR for the `apps/server/` doubling bug found on first real deploy) at first deploy (§2 below), which has now happened on both branches — both have the full application schema.
- [ ] **Deferred, but must happen before real campaign data goes in:** upgrade the prod Neon project from Free to the Launch plan, for its 7-day point-in-time-restore window and automated backup schedule (`Docs/DEPLOY_READINESS.md` §2.4 — Free's 6-hour/1GB-capped PITR window is thin for a bursty usage pattern where a bad write might go unnoticed for days). Not needed to complete the rest of this checklist — flagged here so it isn't silently forgotten. A same-project plan-tier change, not a migration.

## 2. Fly.io (compute)

- [x] **First, outside Fly entirely:** run `docker build -f apps/server/Dockerfile .` from the repo root and confirm it succeeds. Done 2026-07-21 — 23/23 build steps succeeded, including both `pnpm install --frozen-lockfile` stages (confirms the lockfile fix from earlier in this ticket works inside the container build too, not just CI).
- [x] Create a Fly.io account / confirm Alex's existing one, add a payment method. Done.
- [x] `fly launch` (or `fly apps create`) twice, once per environment, using the generated configs as the starting point. Done 2026-07-21 — both apps created with `--no-deploy` (not deployed yet, deliberately: this code isn't on `main` yet, see the note below):
  - `flyctl launch -c fly.dev.toml --name questlog-dev --no-deploy` (`primary_region = "iad"` is a deliberate choice — nearest Fly region to the Neon project's us-east-2 location, not a placeholder)
  - `flyctl launch -c fly.prod.toml --name questlog-prod --no-deploy` (same region, kept in sync with `fly.dev.toml`)

  Note: `flyctl launch` rewrites both `fly.*.toml` files from scratch (re-quotes values, strips comments) — the explanatory comments in both files were restored by hand afterward; the underlying config values are unchanged.

**Was deferred until this branch's code merged `develop` → `main`** — that merge happened, and both first deploys are now done:

- [x] `fly secrets set` on **each** app using the values gathered in step 1 and Alex's own API keys — names come from `deploy/env.dev.example` / `deploy/env.prod.example` (never committed):
  ```
  fly secrets set -c fly.dev.toml DATABASE_URL=<dev Neon connection string> ANTHROPIC_API_KEY=<key> VOYAGE_API_KEY=<key>
  fly secrets set -c fly.prod.toml DATABASE_URL=<prod Neon connection string> ANTHROPIC_API_KEY=<key> VOYAGE_API_KEY=<key> CORS_ORIGIN=<real frontend origin>
  ```
  Set via the Fly dashboard's "Add Secrets" UI rather than the CLI — same effect.
- [x] First deploy of **dev**, run manually (this predates dev's auto-deploy connection — see §3.1 below for dev's current auto-deploy setup):
  ```
  flyctl deploy -c fly.dev.toml
  ```
  This builds `apps/server/Dockerfile` (repo root as build context) and runs the `release_command` (`node dist/db/migrate.js`) against the dev Neon branch before routing traffic. First attempt hit the `apps/server/` path-doubling bug fixed by PR #73 — retried clean after the fix.
- [x] Verify: `curl https://questlog-dev.fly.dev/health` returns `{"status":"ok"}` — confirmed. Went further than the checklist's own bar: a full `campaign.create` → `campaign.list` → delete round-trip against the real dev Neon branch confirmed the DB connection, schema, and pgvector/pg_trgm extensions all actually work, not just that the process boots.
- [x] First deploy of **prod** — ran `flyctl deploy -c fly.prod.toml` manually once (from a `main` checkout, after `develop` → `main` merge) to confirm it works end-to-end. `curl https://questlog-prod.fly.dev/health` returned `{"status":"ok"}`. Same create/list/delete round-trip run against prod confirmed a genuinely clean start (the test campaign was the only row present) and closes T-025's previously-blocked item 2 — see that ticket's report.

### 2.1 Object storage for uploaded files (T-845)

Until these are done, uploads go to a folder on the machine and each deploy removes them. Files uploaded before the bucket exists don't come back.

- [ ] Create the dev bucket from the repo root, under its own name: `fly storage create -c fly.dev.toml --name <dev-bucket-name>`. Keep it private (no `--public`).
- [ ] Create the prod bucket, under a different name: `fly storage create -c fly.prod.toml --name <prod-bucket-name>`. Dev and prod never share a bucket.
- [ ] For each app (`fly.dev.toml`, `fly.prod.toml`), check that `fly secrets list -c fly.<env>.toml` shows `BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. With only some of them the server refuses to start.
- [ ] Once this change is deployed to that app, check that `fly logs -c fly.<env>.toml` shows `Storage: object storage`.
- [ ] On dev, upload a source on the site, then deploy again (`fly deploy -c fly.dev.toml`, or merge something into `develop`).
- [ ] After that deploy, check that the file is still in the bucket: `fly storage dashboard <dev-bucket-name>` lists it under `<campaign id>/<source id>` with its extension.

## 3. Prod auto-deploy (Fly's native GitHub integration)

**Decided 2026-07-21:** prod auto-deploy uses Fly's own GitHub integration (Alex connected it directly in Fly's dashboard), not a custom GitHub Actions workflow — one fewer secret to manage, and no risk of two deploy mechanisms racing each other on the same push. `.github/workflows/deploy.yml` was removed for this reason.

- [ ] In the Fly dashboard, on **`questlog-prod` only** (not `questlog-dev` — dev's own auto-deploy connection is §3.1 below), open the app's GitHub settings and connect it to this repo's **`main`** branch specifically, not `develop`.
- [ ] Confirm the connected app is configured to build via `fly.prod.toml` (which points at `apps/server/Dockerfile` and carries the `release_command` migration step) — Fly's GitHub integration deploys through the app's own `fly.toml`, so as long as `questlog-prod` was created from `fly.prod.toml` (step 2 above), this should already be correct; just double-check in the dashboard before relying on it.
- [ ] Trigger a real `develop` → `main` merge (or Fly's "redeploy" button) once the above is confirmed, and verify it actually builds + runs the migration `release_command`, not just a bare `fly deploy` default.

### 3.1 Dev auto-deploy (Fly's native GitHub integration)

**Decided 2026-07-28:** dev now auto-deploys on every merge to `develop`, the same way prod auto-deploys on merge to `main` — using the same mechanism (Fly's native GitHub integration) for consistency with §3's "one deploy mechanism, no race" reasoning, rather than a separate custom GitHub Actions workflow.

- [x] In the Fly dashboard, on **`questlog-dev` only** (never `questlog-prod`), open the app's GitHub settings and connect it to this repo's **`develop`** branch specifically, not `main`. — confirmed connected by Alex 2026-08-10.
- [ ] Confirm the connected app is configured to build via `fly.dev.toml` (which points at `apps/server/Dockerfile` and carries the `release_command` migration step) — Fly's GitHub integration deploys through the app's own `fly.toml`, so as long as `questlog-dev` was created from `fly.dev.toml` (§2 above), this should already be correct; just double-check in the dashboard before relying on it.
- [ ] Trigger a real merge into `develop` (or Fly's "redeploy" button) once the above is confirmed, and verify it actually builds + runs the migration `release_command`, not just a bare `fly deploy` default.

**If merges stop reaching dev:** automatic deploys were off from 2026-08-09 to 2026-12-24, and reconnecting GitHub on 2026-08-10 did not turn them back on. Signs: `fly releases -a questlog-dev` shows nothing new after a merge, and the dev smoke test fails. In Fly's dashboard, check that deploying on push is on for `develop`, then merge something small: Fly reacts only to new pushes. `/health` shows whether it arrived (§3.2).

### 3.2 Check which commit is running (T-228)

- [ ] Nothing to set in Fly's dashboard. After the next automatic deploy, run `curl https://questlog-dev.fly.dev/health`: `commit` should be the merged commit's full sha. `"unknown"` means Fly's builder didn't include `.git` in the build, and Fly passes no commit of its own; the alternative is deploying from a GitHub Actions workflow with `fly deploy --build-arg GIT_COMMIT=<sha>`. A manual `fly deploy` reports the checked-out commit even with uncommitted changes, and `"unknown"` from a git worktree unless you pass that build argument.

## 4. DNS (only if a custom domain is wanted)

- [ ] Not required — Fly.io's `*.fly.dev` subdomains work out of the box for both apps. Skip unless Alex specifically wants `questlog.example.com`-style custom domains, in which case: add a CNAME/A record per Fly's custom-domain docs, then update `CORS_ORIGIN` in prod's secrets and `deploy/env.prod.example`'s placeholder to match.

## 5. Local `apps/mcp-stdio` client — unaffected by any of the above

- [ ] Nothing to do here. Per `Docs/DEPLOY_READINESS.md` §0/§2.2, `apps/mcp-stdio` stays stdio-only, spawned locally by Claude Desktop, pointed at whichever `DATABASE_URL`/API keys Alex puts in its own config (`apps/mcp-stdio/README.md`) — unaffected by the Fly/Neon setup above unless Alex chooses to point his local MCP client at the hosted dev or prod database instead of his local docker-compose Postgres, which is an existing, already-documented config choice, not a new one this ticket introduces.

## Rules library (T-853)

Once per environment, after the deploy that carries the command, and again when the data in `packages/core/data/` changes. Neither the server boot nor a deploy runs it.

- [ ] Dev: `fly ssh console -a questlog-dev -C "node /repo/apps/server/dist/compendium/load.js"`
- [ ] Prod, after dev: `fly ssh console -a questlog-prod -C "node /repo/apps/server/dist/compendium/load.js"`

Expect `250 rule, 15 condition, 319 spell`. A first run says `Added 584` and `Indexed 584` (more if another set has entries without an index); a later run says `unchanged 584` and `Indexed 0`. If it says `saved without an index`, the app has no `VOYAGE_API_KEY`. If it fails part way, run it again: it carries on where it stopped.

## Cloud environment for the night shift (Alex only)

The environment's **Setup script** field holds:

```
cd "$(git rev-parse --show-toplevel 2>/dev/null || echo /home/user/QuestLog)" && bash scripts/cloud-setup.sh --setup || true
```

Also allow `cdn.playwright.dev`. To test caching (paused since `G-035`), start two sessions a few minutes apart: both must print `cloud-setup: ran at setup at` with the same time. Anything else, leave the trigger off and copy both lines into `Docs/implementation-notes.d/T-192.md`. `FAILED` in the hook output means an install failed; a cached environment keeps it until the setup field is edited.
