#!/bin/sh
# Builds skmtc_lint.wasm to target/wasm-out/, with the same bytes on every
# machine. deno/cli/lint/README.md has the sum of the build that the CLI
# ships, and the skmtc-lint workflow compares its own build with it.
#
# The bytes of a build depend on the machine: rustc's names for a crate have
# a hash of the host and of the folder the crate is in. So the build always
# runs in the same container (x86-64 Linux, one Rust version), in the same
# folder there. Needs Docker. On a Mac with Apple silicon it takes minutes.
#
# For a build to try out, `cargo build --release --lib --target
# wasm32-unknown-unknown` is enough. Its sum is not the one of the CLI.
set -eu

RUST_VERSION=1.100.0

if [ "${SKMTC_LINT_IN_CONTAINER:-}" != 1 ]; then
  here="$(cd "$(dirname "$0")" && pwd)"
  mkdir -p "$here/target/wasm-out"
  exec docker run --rm --platform linux/amd64 \
    -e SKMTC_LINT_IN_CONTAINER=1 \
    -v "$here":/src:ro \
    -v "$here/target/wasm-out":/out \
    "rust:$RUST_VERSION" sh /src/build-wasm.sh
fi

# In the container: a copy of the sources in a folder of its own, so that
# nothing of the host's target folder is read or written.
mkdir -p /build/skmtc-lint
cd /src
cp -R Cargo.toml Cargo.lock src /build/skmtc-lint/
cd /build/skmtc-lint
rustup target add wasm32-unknown-unknown >/dev/null 2>&1
cargo build --release --lib --target wasm32-unknown-unknown --locked
cp target/wasm32-unknown-unknown/release/skmtc_lint.wasm /out/skmtc_lint.wasm
sha256sum /out/skmtc_lint.wasm
