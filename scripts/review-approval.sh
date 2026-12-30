#!/bin/bash
# Brings the Actions bot's approval of a PR in line with its review. Logic:
# packages/ci/src/review-approval.ts. Run by the Review approval workflow.
# Exit: 0, also when the approval is refused.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"
exec packages/ci/node_modules/.bin/tsx packages/ci/src/review-approval.ts "$@"
