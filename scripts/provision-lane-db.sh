#!/bin/bash
# Creates and migrates the test databases of the worktree it is run in. A cloud
# session's hook only runs at session start, so a lane runs this after
# `git worktree add` and `pnpm install`. Locally it is that hook.
set -euo pipefail

CLAUDE_PROJECT_DIR="$(git rev-parse --show-toplevel)"
export CLAUDE_PROJECT_DIR
cd "$CLAUDE_PROJECT_DIR"

# libpq lets these override or redirect -h localhost.
unset PGHOSTADDR PGHOST PGSERVICE PGSERVICEFILE

source scripts/test-db-names.sh
source scripts/db-readiness.sh

if [ -z "$(worktree_hash "$CLAUDE_PROJECT_DIR")" ]; then
	echo "provision-lane-db: $CLAUDE_PROJECT_DIR is not a worktree" >&2
	exit 1
fi

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
	exec bash .claude/hooks/session-db-local.sh
fi

# Over TCP with the role session-db-remote.sh created, the one the tests use.
port="${QUESTLOG_PG_PORT:-5433}"
export PGPASSWORD=questlog

lane_psql_query() {
	psql -h localhost -p "$port" -U questlog -d "$1" -tAc "$2" 2>/dev/null || echo none
}

lane_create_database() {
	psql -h localhost -p "$port" -U questlog -d "$TEST_DB_NAME_DEV" -c "CREATE DATABASE $1"
}

for name in "${TEST_DB_NAMES_CI[@]}"; do
	dbname="$(lane_db_name "$name" "$CLAUDE_PROJECT_DIR")"
	ensure_database_provisioned lane_psql_query lane_create_database \
		"postgresql://questlog:questlog@localhost:${port}/${dbname}" "$dbname"
	issue="$(db_readiness_issue lane_psql_query "$dbname")"
	if [ -n "$issue" ]; then
		echo "provision-lane-db: PROVISIONING FAILED — ${issue}" >&2
		exit 1
	fi
done

echo "provision-lane-db: ${#TEST_DB_NAMES_CI[@]} database(s) ready for $(basename "$CLAUDE_PROJECT_DIR")"
