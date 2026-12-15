#!/bin/sh
# Test in an isolated tree. Optional argument is the pinned source checkout.
set -eu
here=$(CDPATH= cd "$(dirname "$0")" && pwd)
prev=$(CDPATH= cd "$here/../phase-smoothing" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
c=concepts/koe/src/koe_codec.mjs
r=neon/solo02_kawaii/crystal_koe1_renderer.mjs
rev=63e868493b84eabe2100bfb9f2ea10d3a38816ac
for path in "$c" "$r"; do
  mkdir -p "$tmp/$(dirname "$path")"
  if [ "$#" -eq 1 ]; then
    cp "$1/$path" "$tmp/$path"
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
cp "$here"/*.mjs .
node support.mjs
node pitch.mjs
node collision.mjs
node clock.mjs
