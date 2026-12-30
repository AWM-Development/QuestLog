#!/bin/bash
# The night shift's one script (Docs/tickets/EXECUTOR_ROUTINE.md).
#   start-shift.sh                          preflight, budget check, write tmp/shift.json,
#                                           give unlabelled tickets a status
#   start-shift.sh --dry-run [pick options] mode, limits, picks and skips; changes no file
#   start-shift.sh --pick [pick options]    picks and skips for the running shift
#   start-shift.sh --ticket-started <id>    before that ticket's implementer launches; fails past the cap
# Pick options: --ref <git ref>, --named T-### (Alex named it), --only T-###,
#   --plan missing (the tickets still to be planned, for /plan-next).
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

# Not through pnpm, which would add its own output and replace the exit code.
shift_cli() {
	packages/core/node_modules/.bin/tsx packages/core/src/usage-capture/start-shift.ts "$@"
}

pick() {
	local room left cap started
	room="$(shift_cli room)" || {
		echo "$room"
		return 1
	}
	read -r left cap started <<<"$room"
	packages/ci/node_modules/.bin/tsx packages/ci/src/pick-tickets.ts \
		--room "$left" --cap "$cap" --started "$started" "$@"
}

refuse() {
	echo "SHIFT_NOT_STARTED: $1"
	exit 1
}

# What enforces the limits runs from this checkout, so it must be develop's.
CONTROLS=(.claude/settings.json .claude/hooks scripts Docs/tickets/budget.json
	packages/core/src/usage-capture packages/ci/src)

case "${1:-}" in
"")
	[ "$(git rev-parse --git-dir)" = "$(git rev-parse --git-common-dir)" ] ||
		refuse "run this from the primary checkout, not a worktree"
	bash scripts/fetch-shift-refs.sh || refuse "git fetch origin failed"
	git diff --quiet origin/develop -- "${CONTROLS[@]}" ||
		refuse "this checkout's hooks, scripts or budget differs from origin/develop: update it first"
	preflight="$(bash scripts/executor-env-preflight.sh)" || refuse "$preflight"
	echo "$preflight"
	shift_cli start || exit
	# The shift has started: a failed repair is printed and changes nothing else.
	packages/ci/node_modules/.bin/tsx packages/ci/src/repair-status.ts || true
	;;
--dry-run)
	shift
	bash scripts/fetch-shift-refs.sh || refuse "git fetch origin failed"
	shift_cli describe || exit 1
	pick "$@"
	;;
--pick)
	shift
	bash scripts/fetch-shift-refs.sh || exit 1
	pick "$@"
	;;
--ticket-started)
	shift_cli add-ticket "${2:-}"
	;;
*)
	echo "Usage: start-shift.sh [--dry-run | --pick | --ticket-started T-###|S-<n>]" >&2
	exit 2
	;;
esac
