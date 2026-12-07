# skmtc-overlays

A Rust crate that applies OpenAPI Overlay documents to an OpenAPI
document. It reads an Overlay of version
[1.0](https://spec.openapis.org/overlay/v1.0.0.html),
[1.1](https://spec.openapis.org/overlay/v1.1.0.html) or
[1.2](https://spec.openapis.org/overlay/v1.2.0.html).

`skmtc overlay` runs the wasm build of this crate. `skmtc generate` and
the other commands that read a schema run it for a project whose config
lists `overlays`. `deno/cli/overlays/README.md` says how to put a new
build into the CLI.

## What it follows

| Specification | What the crate does | The tests |
| --- | --- | --- |
| Overlay 1.0, 1.1 and 1.2 | Checks a document against the schema of its version. Applies `update`, `remove`, `copy` (1.1) and reusable actions (1.2). | The schema tests, the compliant sets and the examples of OAI/Overlay-Specification: `tests/overlay_spec.rs` |
| [RFC 9535](https://www.rfc-editor.org/rfc/rfc9535) (JSONPath) | Reads all of it and no more. | The 738 tests of the JSONPath Compliance Test Suite: `tests/jsonpath_cts.rs` |
| [RFC 9485](https://www.rfc-editor.org/rfc/rfc9485) (I-Regexp) | Reads the patterns of the JSONPath functions `match` and `search`. | The same suite, and `src/iregexp.rs` |

`tests/fixtures/README.md` names the commit of each copy of those tests.

The crate does not follow one rule of the schemas: two actions of an
Overlay can be the same, and the crate applies each of them. The text
of the specification does not refuse such a document, and that text
wins where a schema differs. `src/document.rs` gives the reason.

`src/overlay.rs` says what each action does, how an Overlay 1.0 differs
from 1.1 and 1.2, and what the crate decides where the specification
says nothing.

The crate does not use `extends` or `$self` to find the OpenAPI
document. The caller gives the document. The crate checks that the two
fields are strings and, in an Overlay 1.2, that they have no fragment.

## Parts

| File | Contents |
| --- | --- |
| `src/json.rs` | Reads strict JSON into a `Value`, in one pass. |
| `src/value.rs` | `Value`: a JSON value that can change. Reads YAML with `skmtc-lint`. Writes JSON. |
| `src/document.rs` | Checks that a document is an Overlay of its version. Gives its actions, with the fields of a reusable action for an action with a `$ref`. |
| `src/jsonpath.rs` | Parses a target and finds its matches. |
| `src/iregexp.rs` | Checks an I-Regexp and runs it with the `regress` crate. |
| `src/overlay.rs` | Applies the actions and makes the report. |
| `src/wasm.rs` | The exports of the wasm module: `start`, `apply`, `finish`. |
| `src/bin/skmtc-overlays.rs` | A command for tests and measurements. |
| `tests/` | The tests of the specifications, and copies of their files. |

## What it takes from skmtc-lint

Only the YAML reader. `skmtc-lint` has a translation of the YAML parser
of Spectral, which reads 13,317 YAML specs of the catalog as
`@stoplight/yaml` reads them. A second YAML reader would be a second
set of differences.

The crate does not use the `Document` of `skmtc-lint`. A `Document`
holds the place of each value in the source and an index of keys, which
lint results need and overlays do not.

- For YAML, the crate calls `skmtc_lint::yaml::read_values`. It gives
  each value to a `Values` that the caller writes, and makes no JSON
  text, no places and no diagnostics. A test in `skmtc-lint` checks that
  it gives the values of `parse`. A 2.3 MB YAML document takes 22 ms on
  the native build. The path through `Document` takes 38 ms.
- For JSON, `src/json.rs` reads the text in one pass. An 11.6 MB JSON
  document takes 21 ms in the wasm module. The path through `Document`
  takes 56 ms.

`read_values` refuses a document with a syntax error or with a key
twice in one map. It reads a key that is not a string, such as the
`200` of a response, as its text.

## YAML in the CLI

The CLI gives the module the OpenAPI document as JSON. For a YAML
document it reads the YAML first with `stringToSchema`, the parser of a
run with no overlays (`toModuleDocument` in
`deno/cli/lib/overlay-headless.ts`). Two YAML parsers do not agree on
every document: on a key that a merge key also brings, on a date, on
`0o17`. With the YAML read in the module, one overlay would change
values of the schema that no action names.

The module reads the Overlay documents themselves, and it reads a YAML
document for a caller that has no other parser, such as the native
command.

The dependency has a cost: a change to `skmtc-lint/` changes the bytes
of this build, so that change must put a new `skmtc_overlays.wasm` into
the CLI. The `skmtc-overlays` workflow fails when it does not. The
dependency turns off the `wasm-exports` feature of `skmtc-lint`, so the
module has only the exports of `src/wasm.rs`.

## Measurements

`harness/bench.ts` compares the wasm module with
`@skmtc/openapi-overlays`. It measures the time from the text of a
document and an overlay to the object that generation reads. "First" is
the first run in a new process, which is what one run of the CLI pays.
"Warm" is the median of 5 runs in that process. The overlays are in
`harness/overlays/`: `fixes` changes a few known places, and `sweep`
has targets with `..` that look at every value.

Measured on 2026-12-07 on a MacBook with Apple silicon, with the build
that the CLI ships (the JSONPath of RFC 9535, Overlay 1.0 to 1.2). Other
work ran on the machine, so each time is the lowest of 5 processes:

| Document | Overlay | TypeScript first | wasm first | TypeScript warm | wasm warm |
| --- | --- | --- | --- | --- | --- |
| OpenAI, YAML, 2.3 MB | `fixes` | 65 ms | 90 ms | 50 ms | 60 ms |
| OpenAI, YAML, 2.3 MB | `sweep` | over 120 s | 91 ms | over 120 s | 60 ms |
| Reapit, JSON, 2.4 MB | `fixes` | 40 ms | 38 ms | 28 ms | 24 ms |
| Reapit, JSON, 2.4 MB | `sweep` | over 120 s | 46 ms | over 120 s | 28 ms |
| GitHub, JSON, 11.6 MB | `fixes` | 197 ms | 108 ms | 155 ms | 85 ms |
| GitHub, JSON, 11.6 MB | `sweep` | fails | 113 ms | fails | 87 ms |

The TypeScript times of the `sweep` rows are from 2026-12-02. Nobody
measured them again: the TypeScript package did not change.

For `fixes`, the two give the same document in each row.

What the numbers say:

- **The actions are a small part of the time.** The native command
  applies `fixes` to the GitHub document in 1 ms and `sweep` in 12 ms.
  The rest of the time is the cost to read the document, write it as
  JSON, and parse that JSON in JavaScript.
- **For a JSON document the module is faster**: 1.1 times for 2.4 MB
  and 1.8 times for 11.6 MB, on the first run.
- **For a YAML document with a usual overlay the module is slower**, by
  about 25 ms on the first run for 2.3 MB. The CLI reads the YAML with
  the parser of a run with no overlays, and then the module reads the
  JSON of it (see "YAML in the CLI"). With the YAML read in the module,
  the first run took 64 ms on 2026-12-02, with the build before this
  one.
- **For a target with `..` the TypeScript package is not usable on a
  large document.** A `remove` there looks at the full document again
  after each removal. On the GitHub document its search stops with
  "Maximum call stack size exceeded", and the package applies nothing.

## Build and test

```sh
cargo test --release
cargo clippy --release --all-targets -- -D warnings

# A wasm build to try out. Its sum is not the one of the CLI.
cargo build --release --lib --target wasm32-unknown-unknown

# The build that the CLI ships. Needs Docker.
./build-wasm.sh

# The measurements above. Each document is a path.
cd harness && deno run -A --config ../../deno/deno.json bench.ts <document> [...]
```

To put a new build into the CLI, run `deno task wasm-sync skmtc-overlays` in
`deno/`. It runs `build-wasm.sh`, copies the module to `deno/cli/overlays/`
and writes its size and sum in `deno/cli/overlays/README.md`. It also does the
same for `skmtc-convert`, which uses this crate. Then run the tests that
`deno/cli/overlays/README.md` names.

`SKMTC_OVERLAYS_TIMINGS=1 target/release/skmtc-overlays --openapi <file>
--overlay <file>` prints the time of each step on stderr.
