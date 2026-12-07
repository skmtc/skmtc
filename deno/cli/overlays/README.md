# The overlays of `skmtc overlay` and `skmtc generate`

`skmtc_overlays.wasm` applies OpenAPI Overlay documents to an OpenAPI
document. `skmtc overlay` runs it, and so does each command that reads the
schema of a project whose config lists `overlays`. It is a build of the crate
in `skmtc-overlays/` at the root of this repository, made with
`skmtc-overlays/build-wasm.sh`.

- Rust: 1.100.0
- Size: 824,100 bytes
- SHA-256: `21f8b53ecf519b5f259ad2711883628907a6733d001602cbdfb3f60edc8ad5db`

The script builds in a container, because the bytes of a build depend on the
machine and on the folder of the crate. The `skmtc-overlays` workflow runs the
same script and compares the sum of its build with the sum above. A change to
the crate that does not put a new build here fails that job.

The module also reads YAML for the CLI: `lib/read-document.ts` gives it a
YAML document and gets JSON.

The module is in part a translation of other projects:

- The merge of an Overlay 1.0 started as a translation of
  `@skmtc/openapi-overlays` (`deno/openapi-overlays`), a port of
  [openapi-overlays-js](https://github.com/lornajane/openapi-overlays-js) by
  Lorna Mitchell (Apache-2.0). The JSONPath is not a translation: it is
  written from RFC 9535.
- The YAML reader is not a translation. It reads the syntax with the
  [saphyr-parser](https://github.com/saphyr-rs/saphyr) crate (MIT or
  Apache-2.0), and the crate gives each node its YAML 1.2 value.

`wasm-file.test.ts` checks the size and the sum against this file.

## Put a new build here

1. Run the sync in `deno/`. It needs Docker and takes minutes:

   ```sh
   deno task wasm-sync skmtc-overlays
   ```

   It runs `skmtc-overlays/build-wasm.sh`, copies
   `skmtc-overlays/target/wasm-out/skmtc_overlays.wasm` to this folder, and
   writes the new size and sum above. The converter uses this crate, so it
   also puts a new build in `../convert/`. For a change to `skmtc-lint/`, run
   `deno task wasm-sync skmtc-lint` instead: it does all three. Add
   `--dry-run` to see the steps first.
2. For a new Rust version, change it here, in the script and in the workflow.
3. Run `deno test --allow-all overlays convert lib/overlay-headless.test.ts
   lib/convert-headless.test.ts` in `deno/cli`.

`lib/overlay-wasm.ts` has the exports that the CLI calls.
`skmtc-overlays/src/wasm.rs` defines them.
