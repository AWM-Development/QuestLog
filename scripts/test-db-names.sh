#!/bin/bash
# Canonical list of local Postgres test-database names. Sourced by
# ci.yml, e2e-release-check.yml, and .claude/hooks/session-db-local.sh/session-db-remote.sh so
# the names exist in exactly one place. Every DB-touching package gets its
# own physical database — no shared `dependsOn` ordering stands in for
# isolation. Why: Docs/IMPLEMENTATION_NOTES.md § T-027, § G-008.

# The bash half of packages/core/src/db/test-db-url.ts: same worktree markers,
# rolling hash, port range and lane suffix. Can't share code across bash/TS, so
# change both together; test-db-url.test.ts checks that they agree.
#
# worktree_hash: $1 = a project dir. Hashes the worktree's name, or with
# $2 = "path" its path from the primary checkout. Prints nothing outside a worktree.
worktree_hash() {
	node -e '
		const markers = ["/tmp/worktrees/", "/.claude/worktrees/"];
		const dir = process.argv[1];
		const starts = markers.map((marker) => dir.indexOf(marker));
		const start = Math.min(...starts.filter((idx) => idx !== -1));
		let name = null;
		let path = null;
		for (let i = 0; i < markers.length; i++) {
			if (starts[i] === -1) continue;
			const nameAt = starts[i] + markers[i].length;
			const candidate = dir.slice(nameAt).split("/")[0];
			if (!candidate) continue;
			name = candidate;
			path = dir.slice(start + 1, nameAt + candidate.length);
			break;
		}
		if (!name) process.exit(0);
		const input = process.argv[2] === "path" ? path : name;
		let hash = 0;
		for (let i = 0; i < input.length; i++) {
			hash = (Math.imul(hash, 31) + input.charCodeAt(i)) >>> 0;
		}
		process.stdout.write(String(hash));
	' "$1" "${2:-name}"
}

# resolveWorktreePort(). Prints nothing outside a worktree.
worktree_port() {
	local hash
	hash="$(worktree_hash "$1")" || return 1
	[ -z "$hash" ] || printf '%s' "$((5433 + hash % 1000 + 1))"
}

# The suffix a cloud worktree's test databases carry; nothing anywhere else.
lane_suffix() {
	[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || return 0
	local hash
	hash="$(worktree_hash "$1" path)" || return 1
	[ -z "$hash" ] || printf '_lane_%08x' "$hash"
}

# laneDbName(). $1 = database name, $2 = project dir.
lane_db_name() {
	local name="$1" suffix
	case "$name" in
		questlog_test*)
			suffix="$(lane_suffix "$2")" || return 1
			name="$name$suffix"
			;;
	esac
	if [ "${#name}" -gt 63 ]; then
		echo "database name $name is longer than Postgres's 63 characters" >&2
		return 1
	fi
	printf '%s\n' "$name"
}

# A database name without any lane suffix.
test_db_base_name() {
	echo "${1%_lane_????????}"
}

TEST_DB_NAME_DEV=questlog
TEST_DB_NAME_CORE=questlog_test_core
TEST_DB_NAME_SERVER=questlog_test_server
TEST_DB_NAME_MCP=questlog_test_mcp
TEST_DB_NAME_OBSERVABILITY=questlog_test_observability
# apps/server's own copy of that schema, so its tests don't truncate the package's.
TEST_DB_NAME_SERVER_OBSERVABILITY=questlog_test_server_observability
TEST_DB_NAMES=("$TEST_DB_NAME_DEV" "$TEST_DB_NAME_CORE" "$TEST_DB_NAME_SERVER" "$TEST_DB_NAME_MCP" "$TEST_DB_NAME_OBSERVABILITY" "$TEST_DB_NAME_SERVER_OBSERVABILITY")
# Test-tier-only names (excludes TEST_DB_NAME_DEV) — for CI provisioning and
# any other consumer that must never create/migrate the dev database.
TEST_DB_NAMES_CI=("$TEST_DB_NAME_CORE" "$TEST_DB_NAME_SERVER" "$TEST_DB_NAME_MCP" "$TEST_DB_NAME_OBSERVABILITY" "$TEST_DB_NAME_SERVER_OBSERVABILITY")

# Whether a database takes packages/observability's schema rather than core's.
is_observability_db() {
	case "$(test_db_base_name "$1")" in
		"$TEST_DB_NAME_OBSERVABILITY" | "$TEST_DB_NAME_SERVER_OBSERVABILITY") return 0 ;;
		*) return 1 ;;
	esac
}

# Maps each test-tier dbname to the migrate command that applies its schema.
# Most packages share packages/core's migrations via @questlog/server's
# db:migrate; packages/observability's schema is independent (G-003) and
# migrates via its own package script instead. Consumed by ci.yml and
# session-db-local.sh/session-db-remote.sh so neither hardcodes a single migrate command for every
# dbname. A function, not an associative array (`declare -A`) — macOS ships
# bash 3.2 by default (no associative-array support), and these hook scripts
# must run under that. Why: Docs/IMPLEMENTATION_NOTES.md § T-053.
test_db_migrate_cmd() {
	if is_observability_db "$1"; then
		echo "pnpm --filter @questlog/observability db:migrate"
	else
		echo "pnpm --filter @questlog/server db:migrate"
	fi
}

# Maps each dbname to the migration journal (repo-relative) that lists what it
# should have applied — same schema-family split as test_db_migrate_cmd above.
test_db_journal_path() {
	if is_observability_db "$1"; then
		echo "packages/observability/src/db/migrations/meta/_journal.json"
	else
		echo "packages/core/src/db/migrations/meta/_journal.json"
	fi
}

# Template-database names for CI's clone-instead-of-replay provisioning
# (T-086). One template per distinct schema family, not one for all of
# TEST_DB_NAMES_CI — packages/observability's schema is independent
# (G-003, see is_observability_db above), so cloning it from a
# core-schema template (or vice versa) would produce the wrong schema.
# Why: Docs/IMPLEMENTATION_NOTES.md § T-086.
TEST_DB_TEMPLATE_CORE=questlog_test_template_core
TEST_DB_TEMPLATE_OBSERVABILITY=questlog_test_template_observability
TEST_DB_TEMPLATES=("$TEST_DB_TEMPLATE_CORE" "$TEST_DB_TEMPLATE_OBSERVABILITY")

# Maps each test-tier dbname to the template it clones from — mirrors
# test_db_migrate_cmd's schema-family split.
test_db_template_name() {
	if is_observability_db "$1"; then
		echo "$TEST_DB_TEMPLATE_OBSERVABILITY"
	else
		echo "$TEST_DB_TEMPLATE_CORE"
	fi
}
