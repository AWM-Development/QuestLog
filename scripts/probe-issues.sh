#!/bin/bash
# Which issue endpoints this session may call. Reads GitHub; changes no file.
#   probe-issues.sh
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
cd "$root" || exit 2

exec packages/ci/node_modules/.bin/tsx packages/ci/src/probe-issues.ts
