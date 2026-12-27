# The oxfmt of `@skmtc/format`

`skmtc_oxfmt.wasm` is oxfmt 0.84.0, the formatter for TypeScript and
JavaScript. It is a build of the crate in `skmtc-oxfmt/` at the root of this
repository, made with `skmtc-oxfmt/build-wasm.sh`.

- Rust: 1.100.0
- Size: 2,261,892 bytes
- SHA-256: `9444602e4f56af0ac8348a120d01f201b591db6167f576cb0c1e80a65b5b7b36`

The script builds in a container, because the bytes of a build depend on the
machine and on the folder of the crate. The `skmtc-oxfmt` workflow runs the
same script and compares the sum of its build with the sum above.

`embedded.ts` has the same build as text. `src/oxfmt.ts` loads that one,
because it also loads from JSR, in a compiled program and in a bundle. A
Cloudflare Worker cannot compile WebAssembly from bytes, so it imports the
`.wasm` file.

`THIRD_PARTY_NOTICES.md` is a copy of `skmtc-oxfmt/THIRD_PARTY_NOTICES.md`,
with the licenses of oxfmt and of its libraries. It is here because the
published package contains only `deno/format`.

`wasm-file.test.ts` checks the four files against each other.

## Put a new build here

1. Run the sync in `deno/`. It needs Docker and takes minutes:

   ```sh
   deno task wasm-sync skmtc-oxfmt
   ```

   It builds the crate, copies the build and the notices to this folder, and
   writes `embedded.ts` and the new size and sum above.
2. For a new Rust version, change it here, in the script and in the workflow.
3. Run `deno test --allow-all format` in `deno/`.
