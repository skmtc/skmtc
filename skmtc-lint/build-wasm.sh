#!/bin/sh
# Builds skmtc_lint.wasm so that its bytes do not depend on the machine: the
# paths of this folder and of cargo's home are not written into the module.
# deno/cli/lint/README.md has the sum of the build that the CLI ships, and CI
# compares the two.
set -eu
cd "$(dirname "$0")"
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
RUSTFLAGS="--remap-path-prefix=$(pwd)=skmtc-lint --remap-path-prefix=$cargo_home=cargo" \
  cargo build --release --lib --target wasm32-unknown-unknown --locked
shasum -a 256 target/wasm32-unknown-unknown/release/skmtc_lint.wasm
