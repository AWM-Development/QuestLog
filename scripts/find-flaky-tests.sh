#!/bin/bash
# Finds flaky tests: runs every package's default test tier repeatedly on the
# code as it is, uncached and past failures. Needs what `pnpm test` needs.
#   find-flaky-tests.sh [--runs <n>] [--max-minutes <n>]
# 10 runs and 60 minutes by default. At the limit, or on Ctrl-C, the run in
# progress is stopped and its partial results are dropped. A run that leaves no
# package any results isn't counted, and no further run is tried.
# Exits 0 when every run finished, whatever it found; otherwise 1.
#
# Prints a summary and writes tmp/flaky-tests.json:
#   runsRequested, runsFinished  numbers; only finished runs are counted below
#   stopped   "completed" | "time-limit" | "interrupted" | "no-results"
#   failure   with "no-results" only: the end of that run's output
#   tests     every test that passed or failed (skipped ones are left out):
#     package         package.json name
#     file            test file, relative to the package
#     name            full test name, its describe blocks included
#     occurrence      1, then 2 for the next test of that name in the file
#     passed, failed  number of runs
#     medianMs        median duration in milliseconds, or null
#     failureMessage  the first one seen, or null
#   flaky     the tests that both passed and failed
#   broken    the tests that failed and never passed
#   crashes   what gave no verdict, so counts as neither pass nor fail:
#     package, run (from 1), reason, and where one test file is the cause,
#     file, message and skipped (names of the tests it skipped, if any)
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 1

exec packages/ci/node_modules/.bin/tsx packages/ci/src/find-flaky-tests.ts "$@"
