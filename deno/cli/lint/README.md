# The linter of `skmtc lint`

`skmtc_lint.wasm` is the linter of OpenAPI documents that `skmtc lint` runs.
It is a build of the crate in `skmtc-lint/` at the root of this repository,
made with `skmtc-lint/build-wasm.sh`.

- Rust: 1.100.0
- Size: 1,953,980 bytes
- SHA-256: `9b5f39be3390024d41319b3b66340813d7610fee84cf11d275488d362f158d14`

The `skmtc-lint` workflow builds the crate with the same script and compares
the sum of its build with the sum above. A change to the crate that does not
put a new build here fails that job.

`THIRD_PARTY_NOTICES.md` is a copy of `skmtc-lint/THIRD_PARTY_NOTICES.md`. The
linter is in part a translation of Spectral and of the projects that Spectral
is built with. The file has their copyright notices and licenses. It is here
because the published package contains only `deno/cli`.

`wasm-file.test.ts` checks the size and the sum against this file, and checks
that the two copies of the notices are equal.

## Put a new build here

1. Build the module with the Rust version above. The script prints the sum:

   ```sh
   skmtc-lint/build-wasm.sh
   ```

2. Copy `skmtc-lint/target/wasm32-unknown-unknown/release/skmtc_lint.wasm`
   and `skmtc-lint/THIRD_PARTY_NOTICES.md` to this folder.
3. Change the Rust version, the size and the sum above.
4. Run `deno test --allow-all lint lib/lint-headless.test.ts` in `deno/cli`.

`lib/lint-wasm.ts` has the exports that the CLI calls. `skmtc-lint/src/wasm.rs`
defines them.
