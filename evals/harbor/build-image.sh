#!/bin/sh
# Build bagaj-eval:latest from a local worker copy; TEXT and INSTRUCTIONS select variants.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
text=${TEXT:-current}
instructions=${INSTRUCTIONS:-present}
[ -x "$repo/node_modules/.bin/wrangler" ] || { echo 'Run npm ci in the repository first.' >&2; exit 1; }
ctx=$(mktemp -d "${TMPDIR:-/tmp}/bagaj-eval-XXXXXX")
trap 'rm -rf "$ctx"' EXIT HUP INT TERM
find "$here/image" -maxdepth 1 -type f -exec cp {} "$ctx"/ \;
mkdir -p "$ctx/migrations" "$ctx/source/dist"
cp "$repo"/worker/migrations/*.sql "$ctx/migrations/"
cp -R "$repo/worker" "$ctx/source/worker"
cp "$repo/wrangler.jsonc" "$repo/package.json" "$repo/tsconfig.json" "$ctx/source/"
ln -s "$repo/node_modules" "$ctx/source/node_modules"
python3 -I "$here/image/variant.py" "$ctx/source/worker/mcp.ts" "$text" "$instructions"
(cd "$ctx/source" && WRANGLER_SEND_METRICS=false ./node_modules/.bin/wrangler deploy --dry-run --outdir "$ctx/worker" >/dev/null)
rm -f "$ctx/worker/index.js.map" "$ctx/worker/README.md"
rm -rf "$ctx/source"
echo "Building local image: text=$text instructions=$instructions"
sg docker -c "docker build -q -t bagaj-eval:latest '$ctx'"
