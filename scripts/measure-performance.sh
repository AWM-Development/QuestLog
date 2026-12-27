#!/bin/bash
# Says how fast QuestLog is, so one week can be compared with the last: the 20
# slowest tests, an uncached build, and the lore searches (by meaning, by keyword
# and combined) against a seeded database of their own. Needs what `pnpm test`
# needs; calls no paid service.
#   measure-performance.sh [--only tests|build|search]
#       [--tests-from <file>] [--compare <file>]
# --tests-from reads a find-flaky-tests.sh report instead of running it three
# times. --compare lists what changed against an earlier result, and refuses one
# from a different kind of machine. Paths are relative to the repository root.
# Exits 0 when it measured, whatever changed; otherwise 1.
#
# Prints a summary and writes tmp/performance.json:
#   commit, date (ISO 8601)
#   loadAverage  {tests, build, search}: 1-minute load just before each part
#   machine   {cpu, cores, memoryGb, platform, node, postgres}; the last two
#             are major versions
#   tests     up to 20, slowest first: {package, file, name, occurrence,
#             medianMs}
#   build     {medianMs, runsMs: [three]}
#   search    seed: {version, largeChunks, smallCampaigns, smallChunks}
#             searches: {meaning, keyword, combined}, each
#             {medianMs, p95Ms, rows (mean per search), timings}
# With --only, the other two parts are absent.
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 1

exec packages/ci/node_modules/.bin/tsx packages/ci/src/measure-performance.ts "$@"
