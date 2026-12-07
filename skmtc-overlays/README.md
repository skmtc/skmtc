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
| `src/value.rs` | `Value`: a JSON value that can change. Writes JSON. |
| `src/yaml.rs` | Reads YAML into a `Value`, as YAML 1.2 says. |
| `src/document.rs` | Checks that a document is an Overlay of its version. Gives its actions, with the fields of a reusable action for an action with a `$ref`. |
| `src/jsonpath.rs` | Parses a target and finds its matches. |
| `src/iregexp.rs` | Checks an I-Regexp and runs it with the `regress` crate. |
| `src/overlay.rs` | Applies the actions and makes the report. |
| `src/wasm.rs` | The exports of the wasm module: `start`, `apply`, `finish`. |
| `src/bin/skmtc-overlays.rs` | A command for tests and measurements. |
| `tests/` | The tests of the specifications, and copies of their files. |

## The YAML reader

`src/yaml.rs` reads a YAML document as YAML 1.2. The
[saphyr-parser](https://github.com/saphyr-rs/saphyr) crate reads the
syntax, and `src/yaml.rs` gives each node its value with the Core Schema
of YAML 1.2.2. The top of that file has the rules, and what the reader
does where YAML has more than JSON.

`tests/yaml_suite.rs` runs the 402 cases of the
[YAML Test Suite](https://github.com/yaml/yaml-test-suite):

- The reader refuses each case that is an error.
- It gives the JSON of the suite for each of the 171 cases that have one
  and that it reads.
- It refuses 48 cases that JSON cannot hold: more than one document, a
  key that is a map or a list, a tag that is not of the Core Schema, a
  key twice. The test has the list.

The crate does not use the YAML reader of `skmtc-lint`. That reader is a
translation of the parser of Spectral, so that `skmtc lint` gives the
results of Spectral. It keeps what that parser gets wrong: `!!str 3` is
a number, and a number is a double. On the suite it gets 64 of 350 case
ids wrong.

For JSON, `src/json.rs` reads the text in one pass. An 11.6 MB JSON
document takes 21 ms in the wasm module.

## YAML in the CLI

The CLI reads every YAML document with this module
(`deno/cli/lib/read-document.ts`): with overlays, with no overlays, and
in `skmtc convert`. So a document has the same values in each command,
and one overlay changes only what its actions name.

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
| OpenAI, YAML, 2.3 MB | `fixes` | 67 ms | 72 ms | 52 ms | 52 ms |
| OpenAI, YAML, 2.3 MB | `sweep` | over 120 s | 73 ms | over 120 s | 50 ms |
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
- **For a YAML document with a usual overlay the two are close**: 72 ms
  and 67 ms on the first run for 2.3 MB. The module reads the YAML
  itself. With no overlay, the module reads that document in 71 ms, and
  the YAML parser of JavaScript that the CLI had before reads it in
  57 ms.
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
