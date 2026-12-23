#!/bin/sh
# OmniGo v0.1.18 has no subframe policy option. Patch a disposable copy only.
set -eu
cd "$(dirname "$0")/.."
action=$1
shift
# Production builds always get a freshly type-checked Vite bundle.
if [ "$action" = build ] || [ "$action" = run ] || [ ! -f web-dist/index.html ]; then
  pnpm build
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/omniwave-build.XXXXXX")
trap 'rm -rf "$work"' EXIT
module=github.com/herlanai/omnigo
go mod download "$module"
src=$(go list -m -f '{{.Dir}}' "$module")
cp -R "$src" "$work/omnigo"
chmod -R u+w "$work/omnigo"
patch -s -F 0 -d "$work/omnigo" -p1 < scripts/omnigo-youtube.patch
cp go.mod "$work/build.mod"
cp go.sum "$work/build.sum"
go mod edit -modfile="$work/build.mod" -replace="$module=$work/omnigo"
go "$action" -modfile="$work/build.mod" "$@"
