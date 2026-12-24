#!/bin/bash
# Sourced by cloud-setup.sh and executor-env-preflight.sh. The pgvector pin is
# the image tag in docker-compose.yml (ci.yml carries the same value).

# $1 = project root. Prints x.y.z, or nothing if there is no readable pin.
pinned_pgvector_version() {
	grep -oE 'pgvector/pgvector:[0-9]+\.[0-9]+\.[0-9]+' "$1/docker-compose.yml" | head -1 | cut -d: -f2
}

# $1 = project root. Prints the commit the pinned version's tag must point at.
pinned_pgvector_commit() {
	grep -oE 'pgvector-commit: [0-9a-f]{40}' "$1/docker-compose.yml" | head -1 | cut -d' ' -f2
}
