# The converter of `skmtc convert`

`skmtc_convert.wasm` converts an OpenAPI document between the versions 2.0,
3.0, 3.1 and 3.2. `skmtc convert` runs it. It is a build of the crate in
`skmtc-convert/` at the root of this repository, made with
`skmtc-convert/build-wasm.sh`.

- Rust: 1.100.0
- Size: 1,289,809 bytes
- SHA-256: `dcb7752f05cd98de7f418a83db236bc86b60677657a981e26855d674c90a31fe`

The script builds in a container, because the bytes of a build depend on the
machine and on the folder of the crate. The `skmtc-convert` workflow runs the
same script and compares the sum of its build with the sum above. A change to
the crate that does not put a new build here fails that job.

The crate has its JSON value from the crate in `skmtc-overlays/`, which reads
documents with the crate in `skmtc-lint/`. So a change to one of those two
crates changes this build too. The workflow also runs for those changes.

The YAML reader of the module is the one of `skmtc-lint`.
`../lint/THIRD_PARTY_NOTICES.md` has the copyright notices and licenses of
the projects that it is a translation of.

`wasm-file.test.ts` checks the size and the sum against this file.

## Put a new build here

1. Build the module. The script needs Docker, and prints the sum:

   ```sh
   skmtc-convert/build-wasm.sh
   ```

2. Copy `skmtc-convert/target/wasm-out/skmtc_convert.wasm` to this folder.
3. Change the size and the sum above. For a new Rust version, change it here,
   in the script and in the workflow.
4. Run `deno test --allow-all convert lib/convert-headless.test.ts` in
   `deno/cli`.

`lib/convert-wasm.ts` has the exports that the CLI calls.
`skmtc-convert/src/wasm.rs` defines them.
