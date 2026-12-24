#!/bin/bash
# Folds Docs/changelog.d/*.md into CHANGELOG.md when a release is cut. Real
# logic lives in packages/ci/src/fold-changelog.ts.
# Usage: scripts/fold-changelog.sh <X.Y.Z> [--dry-run]
set -euo pipefail

exec pnpm --silent --filter @questlog/ci run fold-changelog "$@"
