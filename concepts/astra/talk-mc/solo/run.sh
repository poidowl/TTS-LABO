#!/usr/bin/env bash
# Run only on a disposable copy. No write to the source checkout.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=${1:?Pass a local Nice_boat_period Git repository}
rev=5eaaa81d8d2ff92705a1e3cdc4ae49e99ed6b812
root=$(mktemp -d)
echo "Results in $root/mini_bunshinkyoku"
git -C "$repo" archive "$rev" mini_bunshinkyoku | tar -x -C "$root"
cd "$root/mini_bunshinkyoku"
unset LAB_KOE EXTRA_ONLY
export CARGO_MANIFEST_DIR="$PWD" OUT_DIR="$root/out" CARGO_PKG_VERSION=0.2.0
mkdir -p "$OUT_DIR"
rustc --edition=2021 build.rs -o build
./build
compile() {
    rustc --edition=2021 --crate-type lib --crate-name mini_bunshinkyoku src/lib.rs -C opt-level=1 -o "$1"
    rustc --edition=2021 "$here/bench.rs" --extern mini_bunshinkyoku="$1" -o bench
}
compile libref.rlib
./bench
patch -p1 < "$here/solo.patch"
compile libprobe.rlib
LAB_STAGE=solo ./bench 2>bench.log
LAB_STAGE=balanced ./bench 2>balanced-bench.log
rustc --edition=2021 "$here/demo.rs" --extern mini_bunshinkyoku=libprobe.rlib -o demo
for tag in full core vowels solo balanced; do
    ./demo "$tag" >"$tag.log" 2>"$tag.mask"
done
python3 "$here/analyse.py"
