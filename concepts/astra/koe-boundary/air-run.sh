#!/bin/sh
# Fresh temporary checkout of two pinned files. No changes to your source tree.
# SUMMIT_SRC may point to a verified local copy instead of using git show.
set -eu
here=$(CDPATH= cd "$(dirname "$0")" && pwd)
prev=$here/../phase-smoothing
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export INPUT="${1:-}" OUT="${2:-}"
if [ -n "$INPUT" ] && [ -z "$OUT" ]; then
  echo 'Supply a new output directory with the input.' >&2
  exit 2
fi
if [ -n "$INPUT" ]; then INPUT=$(realpath "$INPUT"); fi
if [ -n "$OUT" ]; then mkdir "$OUT"; OUT=$(cd "$OUT" && pwd); fi
c=concepts/koe/src/koe_codec.mjs
r=neon/solo02_kawaii/crystal_koe1_renderer.mjs
rev=63e868493b84eabe2100bfb9f2ea10d3a38816ac
for path in "$c" "$r"; do
  mkdir -p "$tmp/$(dirname "$path")"
  if [ -n "${SUMMIT_SRC:-}" ]; then
    cp "$SUMMIT_SRC/$path" "$tmp/$path"
  else
    git show "$rev:$path" > "$tmp/$path"
  fi
done
cd "$tmp"
test "$(git hash-object "$c")" = f1864d15731bf773efb19fe7d1f3e2cfef60e6f8
test "$(git hash-object "$r")" = c2758721e76d7a42f6b6fcfae4d354bbfcce8f75
cp "$r" "$(dirname "$r")/original.mjs"
cp "$c" "$(dirname "$c")/original.mjs"
git apply "$prev/01-lowPhase.patch" "$prev/02-encoder-probe.patch"
git apply "$here/support.patch" "$here/pitch.patch" "$here/relative.patch"
git apply "$here/clock.patch" "$here/hold.patch"
# Use the same additional oscillators as the earlier root probe.
sed -n "/^git apply - <<'PATCH'$/,/^PATCH$/p" "$here/root-probe.sh" | sed '1d;$d' | git apply -
p=concepts/astra/koe-boundary
mkdir -p "$p"
cp "$here/bin-air.mjs" "$p/"
cp "$here/contour.mjs" "$here/multirate.mjs" "$here/air-run.mjs" .
cp "$here/../../koe/src/wav_io.mjs" ./wav_io.mjs
git apply "$here/bin-air.patch"
node air-run.mjs
