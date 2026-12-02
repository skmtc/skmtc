#!/bin/sh
# Builds skmtc_convert.wasm to target/wasm-out/, with the same bytes on every
# machine. deno/cli/convert/README.md has the sum of the build that the CLI
# ships, and the skmtc-convert workflow compares its own build with it.
#
# The bytes of a build depend on the machine: rustc's names for a crate have
# a hash of the host and of the folder the crate is in. So the build always
# runs in the same container (x86-64 Linux, one Rust version), in the same
# folder there. Needs Docker. On a Mac with Apple silicon it takes minutes.
#
# The crate has its JSON value from the crate in ../skmtc-overlays, which
# reads YAML with the crate in ../skmtc-lint. So the build takes the sources
# of all three.
#
# For a build to try out, `cargo build --release --lib --target
# wasm32-unknown-unknown` is enough. Its sum is not the one of the CLI.
set -eu

RUST_VERSION=1.100.0

if [ "${SKMTC_CONVERT_IN_CONTAINER:-}" != 1 ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  mkdir -p "$here/target/wasm-out"
  exec docker run --rm --platform linux/amd64 \
    -e SKMTC_CONVERT_IN_CONTAINER=1 \
    -v "$here":/src/skmtc-convert:ro \
    -v "$here/../skmtc-overlays":/src/skmtc-overlays:ro \
    -v "$here/../skmtc-lint":/src/skmtc-lint:ro \
    -v "$here/target/wasm-out":/out \
    "rust:$RUST_VERSION" sh /src/skmtc-convert/build-wasm.sh
fi

# In the container: a copy of the sources in folders of their own, so that
# nothing of the host's target folders is read or written.
for crate in skmtc-convert skmtc-overlays skmtc-lint; do
  mkdir -p "/build/$crate"
  cd "/src/$crate"
  cp -R Cargo.toml Cargo.lock src "/build/$crate/"
done
cd /build/skmtc-convert
rustup target add wasm32-unknown-unknown >/dev/null 2>&1
cargo build --release --lib --target wasm32-unknown-unknown --locked
cp target/wasm32-unknown-unknown/release/skmtc_convert.wasm /out/skmtc_convert.wasm
sha256sum /out/skmtc_convert.wasm
