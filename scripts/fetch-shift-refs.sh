#!/bin/bash
# Fetches develop and the branches an unmerged shift record can be on, for the
# budget check and the morning report. Cloud sessions may only push claude/*.
set -uo pipefail

git fetch -q --prune origin \
	'+refs/heads/develop:refs/remotes/origin/develop' \
	'+refs/heads/chore/shift-*:refs/remotes/origin/chore/shift-*' \
	'+refs/heads/claude/*:refs/remotes/origin/claude/*'
