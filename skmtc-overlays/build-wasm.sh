#!/bin/sh
# Builds skmtc_overlays.wasm to target/wasm-out/, with the same bytes on every
# machine. deno/cli/overlays/README.md has the sum of the build that the CLI
# ships, and the skmtc-overlays workflow compares its own build with it.
#
# The bytes of a build depend on the machine: rustc's names for a crate have
# a hash of the host and of the folder the crate is in. So the build always
# runs in the same container (x86-64 Linux, one Rust version), in the same
# folder there. Needs Docker. On a Mac with Apple silicon it takes minutes.
#
# The crate reads documents with the crate in ../skmtc-lint, so the build
# takes the sources of both.
#
# For a build to try out, `cargo build --release --lib --target
# wasm32-unknown-unknown` is enough. Its sum is not the one of the CLI.
set -eu

RUST_VERSION=1.100.0

if [ "${SKMTC_OVERLAYS_IN_CONTAINER:-}" != 1 ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  mkdir -p "$here/target/wasm-out"
  exec docker run --rm --platform linux/amd64 \
    -e SKMTC_OVERLAYS_IN_CONTAINER=1 \
    -v "$here":/src/skmtc-overlays:ro \
    -v "$here/../skmtc-lint":/src/skmtc-lint:ro \
    -v "$here/target/wasm-out":/out \
    "rust:$RUST_VERSION" sh /src/skmtc-overlays/build-wasm.sh
fi

# In the container: a copy of the sources in folders of their own, so that
# nothing of the host's target folders is read or written.
mkdir -p /build/skmtc-overlays /build/skmtc-lint
cd /src/skmtc-overlays
cp -R Cargo.toml Cargo.lock src /build/skmtc-overlays/
cd /src/skmtc-lint
cp -R Cargo.toml Cargo.lock src /build/skmtc-lint/
cd /build/skmtc-overlays
rustup target add wasm32-unknown-unknown >/dev/null 2>&1
cargo build --release --lib --target wasm32-unknown-unknown --locked
cp target/wasm32-unknown-unknown/release/skmtc_overlays.wasm /out/skmtc_overlays.wasm
sha256sum /out/skmtc_overlays.wasm
