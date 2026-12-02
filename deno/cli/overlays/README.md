# The overlays of `skmtc overlay` and `skmtc generate`

`skmtc_overlays.wasm` applies OpenAPI Overlay documents to an OpenAPI
document. `skmtc overlay` runs it, and so does each command that reads the
schema of a project whose config lists `overlays`. It is a build of the crate
in `skmtc-overlays/` at the root of this repository, made with
`skmtc-overlays/build-wasm.sh`.

- Rust: 1.100.0
- Size: 770,066 bytes
- SHA-256: `dd4ed4004cef90ca3cb34c95d926a04e81fcf4545bd76ea9b71fe9082117e0a4`

The script builds in a container, because the bytes of a build depend on the
machine and on the folder of the crate. The `skmtc-overlays` workflow runs the
same script and compares the sum of its build with the sum above. A change to
the crate that does not put a new build here fails that job.

The crate reads documents with the crate in `skmtc-lint/`, so a change to
`skmtc-lint/` changes this build too. The workflow also runs for those
changes.

The module is in part a translation of other projects:

- The actions and the JSONPath are a translation of `@skmtc/openapi-overlays`
  (`deno/openapi-overlays`), a port of
  [openapi-overlays-js](https://github.com/lornajane/openapi-overlays-js) by
  Lorna Mitchell (Apache-2.0).
- The YAML reader is the one of `skmtc-lint`.
  `../lint/THIRD_PARTY_NOTICES.md` has the copyright notices and licenses of
  the projects that it is a translation of.

`wasm-file.test.ts` checks the size and the sum against this file.

## Put a new build here

1. Build the module. The script needs Docker, and prints the sum:

   ```sh
   skmtc-overlays/build-wasm.sh
   ```

2. Copy `skmtc-overlays/target/wasm-out/skmtc_overlays.wasm` to this folder.
3. Change the size and the sum above. For a new Rust version, change it here,
   in the script and in the workflow.
4. Run `deno test --allow-all overlays lib/overlay-headless.test.ts` in
   `deno/cli`.

`lib/overlay-wasm.ts` has the exports that the CLI calls.
`skmtc-overlays/src/wasm.rs` defines them.
