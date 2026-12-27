# skmtc-oxfmt

[oxfmt](https://oxc.rs/docs/guide/usage/formatter), the formatter for
TypeScript and JavaScript, as a WebAssembly module. `@skmtc/format` runs it.

The oxc project does not publish oxfmt for WebAssembly. This crate calls the
formatter library of oxfmt 0.84.0 and has no formatting code of its own.

| File | Contents |
| --- | --- |
| `src/lib.rs` | Formats one text |
| `src/options.rs` | Reads the options, with their names in `.oxfmtrc.json` |
| `src/wasm.rs` | The exports, which `deno/format/src/oxfmt.ts` calls |
| `harness/notices.mjs` | Writes `THIRD_PARTY_NOTICES.md` |

## Test

```sh
cargo test --release
```

## Move to a new oxfmt

1. Change the tag of the three `oxc` crates in `Cargo.toml`, and run
   `cargo update`.
2. Run the tests, and `node harness/notices.mjs`.
3. Put the new build in the package:
   [`deno/format/oxfmt/README.md`](../deno/format/oxfmt/README.md) has the steps.
