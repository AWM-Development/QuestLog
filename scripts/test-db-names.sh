#!/bin/bash
# Canonical list of local Postgres test-database names. Sourced by
# ci.yml, e2e-release-check.yml, and .claude/hooks/session-db-local.sh/session-db-remote.sh so
# the names exist in exactly one place. Every DB-touching package gets its
# own physical database — no shared `dependsOn` ordering stands in for
# isolation. Why: Docs/IMPLEMENTATION_NOTES.md § T-027, § G-008.

# Mirrors packages/core/src/db/test-db-url.ts's resolveWorktreePort() exactly
# (same marker/name-extraction, same rolling hash, same range/offset) — the
# bash-side half of the port-from-cwd redesign that replaced the
# checksum-derived-port design a silently-unset QUESTLOG_PG_PORT kept
# defaulting past (most recently T-109). Can't literally share code across
# bash/TS, so kept in sync by hand — verified bit-identical against five
# sample worktree names before relying on it; if you change one, change
# both. $1 = a project dir (session-db-local.sh always passes
# $CLAUDE_PROJECT_DIR, which it already requires). Prints nothing (not even
# a trailing newline) when $1 isn't under either recognized worktree layout
# — callers must check for that, same as the TS side returning null.
worktree_port() {
	local project_dir="$1"
	node -e '
		const markers = ["/tmp/worktrees/", "/.claude/worktrees/"];
		const dir = process.argv[1];
		let name = null;
		for (const marker of markers) {
			const idx = dir.indexOf(marker);
			if (idx === -1) continue;
			const rest = dir.slice(idx + marker.length);
			const candidate = rest.split("/")[0];
			if (candidate) { name = candidate; break; }
		}
		if (!name) process.exit(0);
		let hash = 0;
		for (let i = 0; i < name.length; i++) {
			hash = (Math.imul(hash, 31) + name.charCodeAt(i)) >>> 0;
		}
		process.stdout.write(String(5433 + (hash % 1000) + 1));
	' "$project_dir"
}

TEST_DB_NAME_DEV=questlog
TEST_DB_NAME_CORE=questlog_test_core
TEST_DB_NAME_SERVER=questlog_test_server
TEST_DB_NAME_MCP=questlog_test_mcp
TEST_DB_NAME_OBSERVABILITY=questlog_test_observability
TEST_DB_NAMES=("$TEST_DB_NAME_DEV" "$TEST_DB_NAME_CORE" "$TEST_DB_NAME_SERVER" "$TEST_DB_NAME_MCP" "$TEST_DB_NAME_OBSERVABILITY")
# Test-tier-only names (excludes TEST_DB_NAME_DEV) — for CI provisioning and
# any other consumer that must never create/migrate the dev database.
TEST_DB_NAMES_CI=("$TEST_DB_NAME_CORE" "$TEST_DB_NAME_SERVER" "$TEST_DB_NAME_MCP" "$TEST_DB_NAME_OBSERVABILITY")

# Maps each test-tier dbname to the migrate command that applies its schema.
# Most packages share packages/core's migrations via @questlog/server's
# db:migrate; packages/observability's schema is independent (G-003) and
# migrates via its own package script instead. Consumed by ci.yml and
# session-db-local.sh/session-db-remote.sh so neither hardcodes a single migrate command for every
# dbname. A function, not an associative array (`declare -A`) — macOS ships
# bash 3.2 by default (no associative-array support), and these hook scripts
# must run under that. Why: Docs/IMPLEMENTATION_NOTES.md § T-053.
test_db_migrate_cmd() {
	case "$1" in
		"$TEST_DB_NAME_OBSERVABILITY")
			echo "pnpm --filter @questlog/observability db:migrate"
			;;
		*)
			echo "pnpm --filter @questlog/server db:migrate"
			;;
	esac
}

# Maps each dbname to the migration journal (repo-relative) that lists what it
# should have applied — same schema-family split as test_db_migrate_cmd above.
test_db_journal_path() {
	case "$1" in
		"$TEST_DB_NAME_OBSERVABILITY")
			echo "packages/observability/src/db/migrations/meta/_journal.json"
			;;
		*)
			echo "packages/core/src/db/migrations/meta/_journal.json"
			;;
	esac
}

# Template-database names for CI's clone-instead-of-replay provisioning
# (T-086). One template per distinct schema family, not one for all of
# TEST_DB_NAMES_CI — packages/observability's schema is independent
# (G-003, see test_db_migrate_cmd above), so cloning it from a
# core-schema template (or vice versa) would produce the wrong schema.
# Why: Docs/IMPLEMENTATION_NOTES.md § T-086.
TEST_DB_TEMPLATE_CORE=questlog_test_template_core
TEST_DB_TEMPLATE_OBSERVABILITY=questlog_test_template_observability
TEST_DB_TEMPLATES=("$TEST_DB_TEMPLATE_CORE" "$TEST_DB_TEMPLATE_OBSERVABILITY")

# Maps each test-tier dbname to the template it clones from — mirrors
# test_db_migrate_cmd's own case split (same schema-family boundary) rather
# than duplicating that logic with a second, independently-maintained switch.
test_db_template_name() {
	case "$1" in
		"$TEST_DB_NAME_OBSERVABILITY")
			echo "$TEST_DB_TEMPLATE_OBSERVABILITY"
			;;
		*)
			echo "$TEST_DB_TEMPLATE_CORE"
			;;
	esac
}
