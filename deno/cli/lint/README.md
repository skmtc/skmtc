# The linter of `skmtc lint`

`skmtc_lint.wasm` is the linter of OpenAPI documents that `skmtc lint` runs.
It is a build of the crate in `skmtc-lint/` at the root of this repository.

- Source: `skmtc-lint/` as it came into this repository, which is commit
  `dbee7f4` of spectral-rs with the new name
- Rust: 1.100.0
- Size: 1,954,492 bytes
- SHA-256: `d21c5401eff4b3dddda393313befc25699f4be4abddf03cf1d5deecf83063117`

`THIRD_PARTY_NOTICES.md` is a copy of `skmtc-lint/THIRD_PARTY_NOTICES.md`. The
linter is in part a translation of Spectral and of the projects that Spectral
is built with. The file has their copyright notices and licenses. It is here
because the published package contains only `deno/cli`.

`wasm-file.test.ts` checks the size and the sum against this file, and checks
that the two copies of the notices are equal.

## Put a new build here

1. Build the module:

   ```sh
   cd skmtc-lint
   cargo build --release --lib --target wasm32-unknown-unknown
   ```

2. Copy `target/wasm32-unknown-unknown/release/skmtc_lint.wasm` and
   `THIRD_PARTY_NOTICES.md` to this folder.
3. Change the commit, the Rust version, the size and the sum above.
4. Run `deno test --allow-all lint lib/lint-headless.test.ts` in `deno/cli`.

`lib/lint-wasm.ts` has the exports that the CLI calls. `skmtc-lint/src/wasm.rs`
defines them.
