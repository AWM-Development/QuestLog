#!/bin/bash
# Sourced by each SessionStart hook right after it resolves
# CLAUDE_PROJECT_DIR. Every successful path ends in `hook_exit_ok` (never a
# bare `exit 0`), which prints `<script>: completed in <N>s` as the hook's
# last line, so the cold-vs-warm cost of a cloud session is readable straight
# from the hook output. Any other way out prints nothing here and exits
# non-zero. The mark is needed because macOS's bash 3.2 reports 0 to an EXIT
# trap after an unbound variable or a failed `source` under `set -e`.
# Why: Docs/IMPLEMENTATION_NOTES.md § T-192.
hook_timing_install() {
	_hook_timing_name="$1"
	_hook_timing_ok=0
	trap _hook_timing_exit EXIT
}

hook_exit_ok() {
	_hook_timing_ok=1
	exit 0
}

_hook_timing_exit() {
	local rc=$?
	if [ "$_hook_timing_ok" = 1 ]; then
		echo "${_hook_timing_name}: completed in ${SECONDS}s"
	elif [ "$rc" -eq 0 ]; then
		rc=1
	fi
	exit "$rc"
}
