#!/bin/bash
# The slow installs a cloud session needs: apt packages, the pgvector build and
# Playwright's Chromium. Run by the cloud environment's setup script, whose
# filesystem snapshot is reused by later sessions, and by
# session-db-remote.sh when something is still missing. It runs before the
# environment's variables are set and from an unspecified directory, so it must
# not rely on either. Anything already installed is left alone.
# Why: Docs/implementation-notes.d/T-225.md.
#
# Usage: scripts/cloud-setup.sh                      install what is missing
#        scripts/cloud-setup.sh --setup              the same, from the
#          environment's setup field: also records when it ran and how long
#        scripts/cloud-setup.sh --status [installed] print one line saying
#          whether that record is here; `installed` is what was just done
#        scripts/cloud-setup.sh --check [database]   exit 1 if something is
#          missing; `database` looks only at what Postgres needs
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT/scripts/pgvector-version.sh"

# The overrides are for tests.
PG_SHAREDIR="${CLOUD_SETUP_PG_SHAREDIR:-/usr/share/postgresql/16}"
STATE_DIR="${CLOUD_SETUP_STATE_DIR:-/var/lib/questlog-cloud-setup}"
LOG_DIR="${CLOUD_SETUP_LOG_DIR:-/tmp/questlog-cloud-setup}"
APT_PACKAGES=(build-essential postgresql-server-dev-16 git)
export DEBIAN_FRONTEND=noninteractive

PGVECTOR_VERSION="$(pinned_pgvector_version "$ROOT")"
if ! [[ "$PGVECTOR_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
	echo "cloud-setup: could not read the pgvector version from docker-compose.yml" >&2
	exit 1
fi
# The exact version the lockfile resolves; empty until the repo depends on it.
PLAYWRIGHT_VERSION="$(grep -m1 -oE '^  playwright@[0-9]+\.[0-9]+\.[0-9]+' "$ROOT/pnpm-lock.yaml" 2>/dev/null | cut -d@ -f2)"
PLAYWRIGHT_MARK="$STATE_DIR/playwright-$PLAYWRIGHT_VERSION"
# Written only by --setup, so finding it means the setup step's disk is here:
# "<epoch> <UTC time> <seconds taken> <failed parts, or ->".
STAMP="$STATE_DIR/setup-stamp"

apt_missing() {
	local package
	for package in "${APT_PACKAGES[@]}"; do
		[ "$(dpkg-query -W -f='${Status}' "$package" 2>/dev/null)" = "install ok installed" ] || return 0
	done
	return 1
}

# `make install` leaves this behind; dpkg has no record of a source build.
pgvector_missing() {
	[ ! -f "$PG_SHAREDIR/extension/vector--${PGVECTOR_VERSION}.sql" ]
}

playwright_missing() {
	[ -n "$PLAYWRIGHT_VERSION" ] && [ ! -f "$PLAYWRIGHT_MARK" ]
}

install_apt() {
	apt-get update -qq
	apt-get install -y -qq "${APT_PACKAGES[@]}"
}

# Ubuntu's postgresql-16-pgvector is three minors behind the 0.8.5
# hnsw.iterative_scan needs, and PGDG is unreachable from the sandbox's egress
# proxy, so it is built from source (IMPLEMENTATION_NOTES.md § T-125 / § G-034).
install_pgvector() {
	if [ -z "$(pinned_pgvector_commit "$ROOT")" ]; then
		echo "no pgvector-commit line in docker-compose.yml"
		exit 1
	fi
	build_dir="$(mktemp -d)"
	trap 'rm -rf "$build_dir"' EXIT
	git clone --quiet --branch "v${PGVECTOR_VERSION}" --depth 1 \
		https://github.com/pgvector/pgvector.git "$build_dir/pgvector"
	# A tag can be moved, and this build runs as root.
	local expected actual
	expected="$(pinned_pgvector_commit "$ROOT")"
	actual="$(git -C "$build_dir/pgvector" rev-parse HEAD)"
	if [ "$actual" != "$expected" ]; then
		echo "pgvector v${PGVECTOR_VERSION} is at ${actual}, expected ${expected}"
		exit 1
	fi
	# OPTFLAGS="" is load-bearing, not cosmetic — pgvector's default
	# -march=native segfaulted Postgres on CREATE EXTENSION (§ G-034).
	make -C "$build_dir/pgvector" OPTFLAGS="" -j"$(nproc)"
	make -C "$build_dir/pgvector" OPTFLAGS="" install
}

# --with-deps runs apt for Chromium's system libraries, so this part must not
# start before install_apt has finished.
install_playwright() {
	# Outside the checkout: npx would otherwise read the workspace's package.json.
	cd "$(mktemp -d)"
	npx -y "playwright@${PLAYWRIGHT_VERSION}" install --with-deps chromium
	mkdir -p "$STATE_DIR"
	touch "$PLAYWRIGHT_MARK"
}

# $1 = part name, with <name>_missing and install_<name> defined above.
run_part() {
	local name="$1" log="$LOG_DIR/$1.log" start=$SECONDS rc
	if ! "${name}_missing"; then
		echo "cloud-setup: ${name}: already installed, skipped"
		return 0
	fi
	# Call run_part plainly or with `&`: inside `if` or `||` bash ignores this set -e.
	(
		set -e
		"install_${name}"
	) >"$log" 2>&1
	rc=$?
	if [ "$rc" -eq 0 ]; then
		echo "cloud-setup: ${name}: installed in $((SECONDS - start))s"
	else
		echo "cloud-setup: ${name}: FAILED after $((SECONDS - start))s (exit ${rc}), end of ${log}:"
		tail -n 20 "$log"
	fi
	return "$rc"
}

if [ "${1:-}" = "--check" ]; then
	apt_missing && exit 1
	pgvector_missing && exit 1
	[ "${2:-}" != "database" ] && playwright_missing && exit 1
	exit 0
fi

print_status() {
	local epoch at seconds parts line
	if [ -f "$STAMP" ]; then
		read -r epoch at seconds parts <"$STAMP"
		line="ran at setup at ${at} ($((($(date +%s) - epoch) / 60)) minutes ago), ${seconds}s"
		[ "$parts" = "-" ] || line="${line}, FAILED: ${parts}"
		[ -z "$1" ] || line="${line}; $1"
	else
		line="not cached, ${1:-nothing to install}"
	fi
	echo "cloud-setup: ${line}"
}

if [ "${1:-}" = "--status" ]; then
	print_status "${2:-}"
	exit 0
fi

mkdir -p "$LOG_DIR"
failed=()

# A boot-time apt operation outside this repo's control can leave dpkg
# mid-configure, which makes every later apt call fail. A no-op when healthy.
if apt_missing || playwright_missing; then
	dpkg --configure -a >/dev/null 2>&1 || true
fi

run_part apt
apt_rc=$?
[ "$apt_rc" -eq 0 ] || failed+=(apt)

pgvector_pid=""
if [ "$apt_rc" -eq 0 ]; then
	run_part pgvector &
	pgvector_pid=$!
else
	echo "cloud-setup: pgvector: not run, it needs the apt packages"
	pgvector_missing && failed+=(pgvector)
fi
if [ -n "$PLAYWRIGHT_VERSION" ]; then
	run_part playwright &
	playwright_pid=$!
	wait "$playwright_pid" || failed+=(playwright)
else
	echo "cloud-setup: playwright: skipped, not in pnpm-lock.yaml yet"
fi
if [ -n "$pgvector_pid" ]; then
	wait "$pgvector_pid" || failed+=(pgvector)
fi

echo "cloud-setup: total ${SECONDS}s"
if [ "${1:-}" = "--setup" ]; then
	parts="${failed[*]-}"
	parts="${parts// /,}"
	mkdir -p "$STATE_DIR"
	echo "$(date +%s) $(date -u +%Y-%m-%dT%H:%M:%SZ) ${SECONDS} ${parts:--}" >"$STAMP"
fi
if [ "${#failed[@]}" -gt 0 ]; then
	echo "cloud-setup: failed: ${failed[*]}" >&2
	exit 1
fi
