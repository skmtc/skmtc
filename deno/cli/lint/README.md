# The linter of `skmtc lint`

`skmtc_lint.wasm` is the linter of OpenAPI documents that `skmtc lint` runs.
It is a build of the crate in `skmtc-lint/` at the root of this repository,
made with `skmtc-lint/build-wasm.sh`.

- Rust: 1.100.0
- Size: 1,955,019 bytes
- SHA-256: `b86e3ba644b89a95150cd4d7d9c6258fcd9fcc29496a11b13446e53a6021afe6`

The script builds in a container, because the bytes of a build depend on the
machine and on the folder of the crate. The `skmtc-lint` workflow runs the
same script and compares the sum of its build with the sum above. A change to
the crate that does not put a new build here fails that job.

`THIRD_PARTY_NOTICES.md` is a copy of `skmtc-lint/THIRD_PARTY_NOTICES.md`. The
linter is in part a translation of Spectral and of the projects that Spectral
is built with. The file has their copyright notices and licenses. It is here
because the published package contains only `deno/cli`.

`wasm-file.test.ts` checks the size and the sum against this file, and checks
that the two copies of the notices are equal.

## Put a new build here

1. Build the module. The script needs Docker, and prints the sum:

   ```sh
   skmtc-lint/build-wasm.sh
   ```

2. Copy `skmtc-lint/target/wasm-out/skmtc_lint.wasm` and
   `skmtc-lint/THIRD_PARTY_NOTICES.md` to this folder.
3. Change the size and the sum above. For a new Rust version, change it here,
   in the script and in the workflow.
4. Run `deno test --allow-all lint lib/lint-headless.test.ts` in `deno/cli`.

`lib/lint-wasm.ts` has the exports that the CLI calls. `skmtc-lint/src/wasm.rs`
defines them.
