#!/usr/bin/env bash
# engineering-standard v1: local and CI verification
set -euo pipefail
cd "$(dirname "$0")/.."

bash -n install.sh
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
bun build statusline.ts --target=bun --outdir "$out"
test -s "$out/statusline.js"
