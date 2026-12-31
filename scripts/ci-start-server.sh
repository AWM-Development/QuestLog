#!/bin/bash
# Starts the built server, waits for /health to answer, then stops it, so a
# bundle that can't start fails the PR. /health answers without a working
# database: this proves the bundle starts and listens, and nothing more.
#
# Usage: scripts/ci-start-server.sh [bundle]   (default apps/server/dist/main.js)
# The server processes pending imports at startup, so it only ever gets this
# checkout's own test databases: a caller's DATABASE_URL is ignored.
# CI_START_SERVER_TIMEOUT is the time limit in seconds (default 30).
set -uo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
source "$root/scripts/test-db-names.sh" || exit 1

bundle="${1:-$root/apps/server/dist/main.js}"
limit="${CI_START_SERVER_TIMEOUT:-30}"

# A preload in it (dotenv/config) could load a .env over what is set below.
unset NODE_OPTIONS

db_port="${QUESTLOG_PG_PORT:-}"
# It goes into the address, where anything but digits could change the host.
case "$db_port" in
	*[!0-9]*)
		echo "ci-start-server: QUESTLOG_PG_PORT must be a number" >&2
		exit 1
		;;
esac
# A cloud session serves every worktree from one Postgres on 5433.
if [ -z "$db_port" ] && [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
	db_port="$(worktree_port "$root")" || exit 1
fi
db_server="postgresql://questlog:questlog@localhost:${db_port:-5433}"
dbname="$(lane_db_name "$TEST_DB_NAME_SERVER" "$root")" || exit 1
obs_dbname="$(lane_db_name "$TEST_DB_NAME_SERVER_OBSERVABILITY" "$root")" || exit 1
# Both set, not unset, so that nothing reading a .env file later can supply them.
export DATABASE_URL="$db_server/$dbname"
export OBSERVABILITY_DATABASE_URL="$db_server/$obs_dbname"
# Never a paid service.
export VOYAGE_API_KEY=dummy ANTHROPIC_API_KEY=dummy
unset ANTHROPIC_BASE_URL ANTHROPIC_AUTH_TOKEN
# Empty counts as not set: a shell's own AWS keys would read as partly configured storage.
export BUCKET_NAME="" AWS_ENDPOINT_URL_S3="" AWS_ACCESS_KEY_ID="" AWS_SECRET_ACCESS_KEY=""

PORT="$(node -e 'const s = require("node:net").createServer(); s.listen(0, () => { console.log(s.address().port); s.close(); });')" || exit 1
export PORT

log="$(mktemp)" || exit 1
pid=""

cleanup() {
	if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
		kill "$pid" 2>/dev/null
		for _ in {1..30}; do
			kill -0 "$pid" 2>/dev/null || break
			sleep 0.1
		done
		kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
		wait "$pid" 2>/dev/null
	fi
	rm -f "$log"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
	echo "ci-start-server: $bundle $1. Its output:" >&2
	cat "$log" >&2
	exit 1
}

node "$bundle" >"$log" 2>&1 &
pid=$!

start=$SECONDS
while true; do
	code="$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$PORT/health")"
	# Checked after the request, so an answer from something else on the port
	# can't pass a server that has already exited.
	if ! kill -0 "$pid" 2>/dev/null; then
		wait "$pid"
		fail "exited with status $? before answering /health"
	fi
	[ "$code" = 200 ] && break
	[ $((SECONDS - start)) -le "$limit" ] || fail "did not answer /health within ${limit}s"
	sleep 0.2
done

echo "ci-start-server: $bundle answered /health"
