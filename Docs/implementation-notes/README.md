# Implementation notes

Non-obvious decisions and gotchas that aren't derivable from reading the code, by area. They are excerpted into ticket bodies as needed; read them in full only for audit or maintenance sessions.

- New notes go in [`../implementation-notes.d/`](../implementation-notes.d/README.md), one file per ticket. These topic files hold the older entries; edit a note where it already is.
- Fragments whose content moved to a `Docs/wiki/` page are kept unchanged in [`../archive/implementation-notes/`](../archive/implementation-notes/).
- Retired entries: [`../IMPLEMENTATION_NOTES_ARCHIVE.md`](../IMPLEMENTATION_NOTES_ARCHIVE.md).
- An old `IMPLEMENTATION_NOTES.md § T-###` citation resolves through the index below, until T-181 rewrites them. An id that isn't listed may be in `implementation-notes.d/` or the archive.

| File | Covers |
| --- | --- |
| [`database.md`](../archive/implementation-notes/database.md) | schema, migrations, search, and test or sandbox databases. Now in the wiki (`Docs/wiki/Home.md`); the old file is archived |
| [`pipeline-executor.md`](pipeline-executor.md) | how tickets get picked up, guarded, reviewed, merged and measured |
| [`backend-services.md`](../archive/implementation-notes/backend-services.md) | `apps/server`, `packages/core`, `packages/mcp`, `packages/shared` and the MCP tools. Now in the wiki (`Docs/wiki/Home.md`); the old file is archived |
| [`frontend.md`](frontend.md) | the web apps, including the observability dashboard |
| [`tooling-infra.md`](tooling-infra.md) | the build, TypeScript, tests, CI and session setup |

## Index by id

"Entry" is the file with the id's own heading. "Also mentioned" lists other files that name it.

| Id | Entry | Also mentioned |
| --- | --- | --- |
| G-001 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-003 | [database](../archive/implementation-notes/database.md) | [pipeline-executor](pipeline-executor.md), [backend-services](../archive/implementation-notes/backend-services.md), [tooling-infra](tooling-infra.md) |
| G-006 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-007 | — | [tooling-infra](tooling-infra.md) |
| G-008 | [database](../archive/implementation-notes/database.md) | — |
| G-010 | [pipeline-executor](pipeline-executor.md) | — |
| G-011 | [pipeline-executor](pipeline-executor.md) | — |
| G-012 | — | [pipeline-executor](pipeline-executor.md) |
| G-013 | — | [pipeline-executor](pipeline-executor.md) |
| G-014 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-016 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-018 | [database](../archive/implementation-notes/database.md) | — |
| G-019 | — | [database](../archive/implementation-notes/database.md) |
| G-020 | [pipeline-executor](pipeline-executor.md) | [tooling-infra](tooling-infra.md) |
| G-021 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-023 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-024 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-025 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-026 | [pipeline-executor](pipeline-executor.md) | — |
| G-027 | [pipeline-executor](pipeline-executor.md) | — |
| G-028 | [pipeline-executor](pipeline-executor.md) | — |
| G-029 | [pipeline-executor](pipeline-executor.md) | — |
| G-031 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-032 | [backend-services](../archive/implementation-notes/backend-services.md) | [pipeline-executor](pipeline-executor.md) |
| G-033 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-034 | — | [pipeline-executor](pipeline-executor.md), [tooling-infra](tooling-infra.md) |
| G-035 | [pipeline-executor](pipeline-executor.md) | — |
| G-036 | [backend-services](../archive/implementation-notes/backend-services.md) | [database](../archive/implementation-notes/database.md) |
| G-037 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-038 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-039 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-040 | [pipeline-executor](pipeline-executor.md) | — |
| G-041 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-043 | [frontend](frontend.md) | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-047 | [backend-services](../archive/implementation-notes/backend-services.md) | [frontend](frontend.md) |
| G-048 | [backend-services](../archive/implementation-notes/backend-services.md) | [frontend](frontend.md) |
| G-049 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| G-053 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| G-999 | — | [pipeline-executor](pipeline-executor.md) |
| T-000 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-002 | — | [database](../archive/implementation-notes/database.md) |
| T-003 | — | [database](../archive/implementation-notes/database.md) |
| T-004 | — | [database](../archive/implementation-notes/database.md) |
| T-007 | — | [database](../archive/implementation-notes/database.md) |
| T-008 | — | [tooling-infra](tooling-infra.md) |
| T-009 | — | [database](../archive/implementation-notes/database.md) |
| T-012 | — | [database](../archive/implementation-notes/database.md) |
| T-014 | — | [database](../archive/implementation-notes/database.md) |
| T-016 | — | [database](../archive/implementation-notes/database.md), [tooling-infra](tooling-infra.md) |
| T-018 | — | [database](../archive/implementation-notes/database.md) |
| T-019 | — | [tooling-infra](tooling-infra.md) |
| T-025 | — | [database](../archive/implementation-notes/database.md) |
| T-026 | — | [database](../archive/implementation-notes/database.md), [backend-services](../archive/implementation-notes/backend-services.md) |
| T-027 | [database](../archive/implementation-notes/database.md) | — |
| T-028 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-033 | — | [pipeline-executor](pipeline-executor.md) |
| T-035 | — | [pipeline-executor](pipeline-executor.md) |
| T-036 | — | [pipeline-executor](pipeline-executor.md) |
| T-037 | — | [pipeline-executor](pipeline-executor.md) |
| T-040 | — | [pipeline-executor](pipeline-executor.md) |
| T-041 | [pipeline-executor](pipeline-executor.md) | — |
| T-042 | [backend-services](../archive/implementation-notes/backend-services.md) | [database](../archive/implementation-notes/database.md) |
| T-043 | [database](../archive/implementation-notes/database.md) | — |
| T-044 | — | [frontend](frontend.md) |
| T-046 | [pipeline-executor](pipeline-executor.md) | [database](../archive/implementation-notes/database.md) |
| T-048 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-050 | — | [pipeline-executor](pipeline-executor.md), [frontend](frontend.md) |
| T-052 | — | [database](../archive/implementation-notes/database.md), [tooling-infra](tooling-infra.md) |
| T-053 | [database](../archive/implementation-notes/database.md) | [pipeline-executor](pipeline-executor.md), [backend-services](../archive/implementation-notes/backend-services.md) |
| T-054 | [backend-services](../archive/implementation-notes/backend-services.md) | [database](../archive/implementation-notes/database.md), [frontend](frontend.md), [tooling-infra](tooling-infra.md) |
| T-055 | [pipeline-executor](pipeline-executor.md) | [database](../archive/implementation-notes/database.md), [backend-services](../archive/implementation-notes/backend-services.md), [tooling-infra](tooling-infra.md) |
| T-056 | — | [database](../archive/implementation-notes/database.md) |
| T-057 | [frontend](frontend.md) | [pipeline-executor](pipeline-executor.md) |
| T-057a | [frontend](frontend.md) | — |
| T-058 | [frontend](frontend.md) | [pipeline-executor](pipeline-executor.md), [backend-services](../archive/implementation-notes/backend-services.md) |
| T-059 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-060 | [database](../archive/implementation-notes/database.md) | — |
| T-061 | — | [pipeline-executor](pipeline-executor.md) |
| T-062 | — | [pipeline-executor](pipeline-executor.md) |
| T-064 | [backend-services](../archive/implementation-notes/backend-services.md) | [database](../archive/implementation-notes/database.md) |
| T-065 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-068 | [backend-services](../archive/implementation-notes/backend-services.md) | [tooling-infra](tooling-infra.md) |
| T-069 | [pipeline-executor](pipeline-executor.md) | [database](../archive/implementation-notes/database.md), [tooling-infra](tooling-infra.md) |
| T-070 | [pipeline-executor](pipeline-executor.md) | — |
| T-071 | [database](../archive/implementation-notes/database.md) | [pipeline-executor](pipeline-executor.md), [tooling-infra](tooling-infra.md) |
| T-072 | — | [database](../archive/implementation-notes/database.md), [pipeline-executor](pipeline-executor.md) |
| T-073 | [pipeline-executor](pipeline-executor.md) | [tooling-infra](tooling-infra.md) |
| T-075 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-076 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-078 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-079 | [backend-services](../archive/implementation-notes/backend-services.md) | [tooling-infra](tooling-infra.md) |
| T-080 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-081 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-083 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-084 | [pipeline-executor](pipeline-executor.md) | — |
| T-085 | — | old file header only |
| T-086 | [tooling-infra](tooling-infra.md) | — |
| T-087 | [pipeline-executor](pipeline-executor.md) | — |
| T-089 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-092 | — | [database](../archive/implementation-notes/database.md) |
| T-093 | — | [tooling-infra](tooling-infra.md) |
| T-095 | [pipeline-executor](pipeline-executor.md) | — |
| T-098 | [database](../archive/implementation-notes/database.md) | [pipeline-executor](pipeline-executor.md), [tooling-infra](tooling-infra.md) |
| T-099 | [database](../archive/implementation-notes/database.md) | — |
| T-100 | — | [pipeline-executor](pipeline-executor.md) |
| T-101 | [backend-services](../archive/implementation-notes/backend-services.md) | [pipeline-executor](pipeline-executor.md) |
| T-102 | — | [pipeline-executor](pipeline-executor.md) |
| T-103 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-104 | [pipeline-executor](pipeline-executor.md) | — |
| T-105 | [pipeline-executor](pipeline-executor.md) | — |
| T-106 | — | [pipeline-executor](pipeline-executor.md) |
| T-108 | [database](../archive/implementation-notes/database.md) | [pipeline-executor](pipeline-executor.md) |
| T-109 | [pipeline-executor](pipeline-executor.md) | [database](../archive/implementation-notes/database.md) |
| T-110 | [pipeline-executor](pipeline-executor.md) | — |
| T-111 | [pipeline-executor](pipeline-executor.md) | — |
| T-112 | [pipeline-executor](pipeline-executor.md) | [tooling-infra](tooling-infra.md) |
| T-113 | — | [pipeline-executor](pipeline-executor.md) |
| T-114 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-115 | [pipeline-executor](pipeline-executor.md) | — |
| T-116 | [pipeline-executor](pipeline-executor.md) | — |
| T-117 | — | [tooling-infra](tooling-infra.md) |
| T-118 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-119 | — | [pipeline-executor](pipeline-executor.md), [backend-services](../archive/implementation-notes/backend-services.md) |
| T-120 | [tooling-infra](tooling-infra.md) | — |
| T-121 | [tooling-infra](tooling-infra.md) | — |
| T-123 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-125 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-126 | — | [pipeline-executor](pipeline-executor.md) |
| T-127 | [pipeline-executor](pipeline-executor.md) | [tooling-infra](tooling-infra.md) |
| T-128 | [tooling-infra](tooling-infra.md) | — |
| T-130 | [pipeline-executor](pipeline-executor.md) | — |
| T-131 | [pipeline-executor](pipeline-executor.md) | [database](../archive/implementation-notes/database.md) |
| T-132 | [pipeline-executor](pipeline-executor.md) | — |
| T-134 | — | [pipeline-executor](pipeline-executor.md) |
| T-135 | — | [pipeline-executor](pipeline-executor.md) |
| T-136 | — | [pipeline-executor](pipeline-executor.md) |
| T-137 | — | [pipeline-executor](pipeline-executor.md) |
| T-138 | [tooling-infra](tooling-infra.md) | [database](../archive/implementation-notes/database.md) |
| T-139 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-140 | [pipeline-executor](pipeline-executor.md) | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-141 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-143 | [backend-services](../archive/implementation-notes/backend-services.md) | [tooling-infra](tooling-infra.md) |
| T-145 | [tooling-infra](tooling-infra.md) | [pipeline-executor](pipeline-executor.md) |
| T-147 | [pipeline-executor](pipeline-executor.md) | — |
| T-152 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-153 | — | [pipeline-executor](pipeline-executor.md) |
| T-154 | [database](../archive/implementation-notes/database.md) | — |
| T-156 | [database](../archive/implementation-notes/database.md) | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-157 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-158 | [frontend](frontend.md) | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-159 | — | [tooling-infra](tooling-infra.md) |
| T-161 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-162 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-163 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-164 | [backend-services](../archive/implementation-notes/backend-services.md) | [tooling-infra](tooling-infra.md) |
| T-165 | — | [frontend](frontend.md) |
| T-166 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-168 | — | [frontend](frontend.md) |
| T-170 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-171 | [database](../archive/implementation-notes/database.md) | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-172 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-173 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-174 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-175 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-178 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-179 | [pipeline-executor](pipeline-executor.md) | — |
| T-180 | — | [pipeline-executor](pipeline-executor.md) |
| T-181 | — | [pipeline-executor](pipeline-executor.md) |
| T-183 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-184 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-191 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-192 | [pipeline-executor](pipeline-executor.md) | — |
| T-193 | [pipeline-executor](pipeline-executor.md) | — |
| T-200 | — | [backend-services](../archive/implementation-notes/backend-services.md) |
| T-208 | [pipeline-executor](pipeline-executor.md) | — |
| T-209 | [pipeline-executor](pipeline-executor.md) | — |
| T-210 | [pipeline-executor](pipeline-executor.md) | — |
| T-211 | [backend-services](../archive/implementation-notes/backend-services.md) | — |
| T-213 | [pipeline-executor](pipeline-executor.md) | — |
| T-220 | — | [pipeline-executor](pipeline-executor.md) |
| T-221 | — | [pipeline-executor](pipeline-executor.md) |
| T-227 | — | [pipeline-executor](pipeline-executor.md) |

## Headings without an id

| Heading | File |
| --- | --- |
| Session notes (T-012 investigation, won't-fix) — 2026-07-16 | [database](../archive/implementation-notes/database.md) |
| Database Migrations | [database](../archive/implementation-notes/database.md) |
| Database | [database](../archive/implementation-notes/database.md) |
| Agentic pipeline — CI hardening & branch protection (Phase 2, 2026-07) | [pipeline-executor](pipeline-executor.md) |
| Executor bootstrap: `fetch` then `Read` as two separate lines let the read see stale content (found live, 2026-07-30) | [pipeline-executor](pipeline-executor.md) |
| `session-start.sh` split into three `SessionStart` hooks (2026-08-20) | [pipeline-executor](pipeline-executor.md) |
| Branch model (2026-07 — `develop` reinstated as the integration branch) | [pipeline-executor](pipeline-executor.md) |
| `packages/shared/src/validators/index.ts` barrel-export drift guard (2026-08-20) | [backend-services](../archive/implementation-notes/backend-services.md) |
| Tooling | [tooling-infra](tooling-infra.md) |
| TypeScript & Module Resolution | [tooling-infra](tooling-infra.md) |
