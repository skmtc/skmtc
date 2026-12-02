# skmtc-convert

A Rust crate that converts an OpenAPI document between versions 2.0
(Swagger), 3.0, 3.1 and 3.2, up and down.

`skmtc convert` runs the wasm build of this crate.
`deno/cli/convert/README.md` says how to put a new build into the CLI. A
server can use the crate too: from Rust as a library, or from JavaScript
as a wasm module. See "Use it as a library".

## Steps

A conversion is a chain of steps between neighbor versions. There are six
steps, one file each in `src/steps/`:

STEPS_TABLE

`convert` finds the version that the document has, and runs the steps in
order until the document has the version asked for. A conversion from 2.0
to 3.2 runs three steps: 2.0 to 3.0, 3.0 to 3.1 and 3.1 to 3.2. A
conversion from 3.1 to 2.0 runs two: 3.1 to 3.0 and 3.0 to 2.0. A document
that has the version asked for already does not change.

Each step changes the document in place. It keeps the order of the keys
where it can. It sets the version field: `swagger: "2.0"`, or `openapi`
with `3.0.4`, `3.1.2` or `3.2.0`.

The crate does not read other files. A `$ref` to another file or to a URL
stays as it is.

## Parts

| File | Contents |
| --- | --- |
| `src/convert.rs` | `convert`: the chain of steps. |
| `src/version.rs` | `Version`: reads the version of a document. |
| `src/note.rs` | `Note` and `Level`: what a step says about a loss. |
| `src/util.rs` | Helpers to read and change a `Value`. |
| `src/steps/` | One module for each step. |
| `src/wasm.rs` | The exports of the wasm module. |
| `src/bin/skmtc-convert.rs` | A command for tests and measurements. |

The JSON value (`Value`), the JSON reader and the JSON writer are those of
the crate in `../skmtc-overlays`. That crate reads YAML with the crate in
`../skmtc-lint`. A `Value` keeps the members of an object in the order of
the source, and keeps each number as the text of the source. So `1.0`
stays `1.0`, and a large integer does not lose digits.

## Notes

A step adds a `Note` for each place where the target version cannot say
what the source said. A note has three fields:

| Field | Contents |
| --- | --- |
| `level` | `Info` or `Warning`. |
| `pointer` | The place in the document, as a JSON pointer such as `#/paths/~1pets/get`. |
| `message` | What the step did there. |

- `Info`: the document changed, with no loss of meaning that matters to a
  reader.
- `Warning`: something of the source is lost, or is kept only as an `x-`
  extension.

The notes are in the order of the steps. A conversion with no notes lost
nothing. Show the warnings to the person who asked for the conversion.

EXTENSIONS_SECTION

## Use it as a library

### From Rust

The crate is not on crates.io. Add it by path, from a crate in this
repository:

```toml
[dependencies]
skmtc-convert = { path = "../skmtc-convert" }
```

From another repository, add it by git. Cargo finds the crate in the
repository by its name:

```toml
[dependencies]
skmtc-convert = { git = "https://github.com/skmtc/skmtc.git", rev = "<commit>" }
```

The crate depends only on `skmtc-overlays`. Through `skmtc-lint` that
brings two crates from crates.io: `regress` and `url`.

A complete example. It reads a document, converts it to 3.1, prints the
notes, and prints the document as JSON:

```rust
use skmtc_convert::{Level, Value, Version, convert};

fn main() -> Result<(), String> {
    let text = std::fs::read_to_string("openapi.yaml").map_err(|error| error.to_string())?;

    // Reads JSON or YAML. Text that starts with `{` is read as strict JSON.
    let mut document = Value::parse_document(text)?;

    // Changes `document` in place. The error is for a document that does
    // not say which version it has.
    let converted = convert(&mut document, Version::V3_1)?;

    eprintln!("{} to {}", converted.from.minor(), converted.to.minor());
    for note in &converted.notes {
        let level = match note.level {
            Level::Info => "info",
            Level::Warning => "warning",
        };
        eprintln!("{level}: {}: {}", note.pointer, note.message);
    }

    // 2 spaces for each level. 0 gives one line.
    println!("{}", document.to_json(2));
    Ok(())
}
```

The API:

| Item | What it does |
| --- | --- |
| `Value::parse_document(String) -> Result<Value, String>` | Reads JSON or YAML. The error says why the text cannot be read. |
| `convert(&mut Value, Version) -> Result<Converted, String>` | Converts in place. |
| `Converted { from, to, notes }` | The version the document had, the version it has now, and the notes. |
| `Version::parse(&str) -> Option<Version>` | Reads `2.0`, `3.0`, `3.1`, `3.2`, or a full version such as `3.0.3`. |
| `Version::of(&Value) -> Option<Version>` | The version that a document says it has. |
| `Value::to_json(indent) -> String` | Writes JSON. |
| `Note::push_json(&mut String)` | Writes one note as JSON, in the shape of the report below. |

Things to know for a server:

- `convert` does not panic on a document, whatever it contains. The
  reader refuses a document with more than 1024 levels, and the steps
  stop at that depth too.
- `convert` has no global state. Threads can convert different documents
  at the same time.
- When `convert` returns an error, the document did not change.
- On a `wasm32` target the crate always compiles `src/wasm.rs`, which
  exports the C symbols `alloc`, `free`, `start`, `convert` and `finish`.
  A Rust server that itself builds to `wasm32` gets these exports in its
  own module. For such a server, load the built `skmtc_convert.wasm` as a
  separate module instead, as the next section shows.

### From a host of the wasm module

A host that runs JavaScript, such as a Cloudflare Worker or a Deno
server, loads `skmtc_convert.wasm`. Use the file in `deno/cli/convert/`,
or make a build (see "Build and test").

The module has no imports and does not use wasm-bindgen. It exports
`memory` and five functions. All numbers are `i32` for the host:

| Export | Contract |
| --- | --- |
| `alloc(len) -> ptr` | Allocates `len` bytes. The host copies the UTF-8 text of the document there. |
| `start(ptr, len) -> ptr` | Reads the document: `len` bytes of JSON or YAML at `ptr`, which came from `alloc(len)`. The module takes the bytes over, so the host must not free them. Returns 0, or a buffer with the reason that the document cannot be read. |
| `convert(to) -> ptr` | Converts the document. `to` is 20, 30, 31 or 32, for 2.0, 3.0, 3.1 and 3.2. Returns a buffer with the report as JSON, or 0 when there is no document. |
| `finish(indent) -> ptr` | Returns a buffer with the document as JSON. `indent` is the count of spaces for each level, and 0 gives one line. Returns 0 when there is no document. The module drops the document. |
| `free(ptr, len)` | Frees a buffer that the module returned. |

A buffer that the module returns is a length and then the text:
`[len: u32 little-endian][len bytes of UTF-8]`. Free it with
`free(ptr, len + 4)`.

The report of `convert`:

```ts
type Note = { level: 'info' | 'warning'; pointer: string; message: string }

type Report =
  | { error: null; from: '2.0' | '3.0' | '3.1' | '3.2'; to: '2.0' | '3.0' | '3.1' | '3.2'; notes: Note[] }
  | { error: string; from: null; to: null; notes: [] }
```

`error` is a string when the document does not say which version it has,
or when `to` is not one of the four numbers.

Rules for the host:

- **Read `memory.buffer` again after each call.** A call can grow the
  memory. Then `memory.buffer` is a new object, and a view on the old one
  has length 0.
- **Call `finish` after each `start` that returned 0**, also when the
  report has an error. The module holds the document until `finish`, or
  until the next `start`.
- **One document at a time for each instance.** `start` replaces the
  document of an earlier `start`. Do the three calls with no `await`
  between them, so that two requests do not mix.
- `convert` can run more than once before `finish`. Each call converts
  the document from the version it has then.
- A pointer above 2 GiB is a negative `i32`. Make it unsigned with
  `>>> 0` before use.
- The build has `panic = "abort"`. A trap ends the call with a
  `WebAssembly.RuntimeError`, and the instance must not be used again.
  No known document causes a trap. For a server that lives long, catch
  the error and make a new instance.

A complete example, with no dependencies. `toConverter` takes a compiled
module and returns a function that converts one document:

```ts
type OpenApiVersion = '2.0' | '3.0' | '3.1' | '3.2'

type Note = { level: 'info' | 'warning'; pointer: string; message: string }

type Report =
  | { error: null; from: OpenApiVersion; to: OpenApiVersion; notes: Note[] }
  | { error: string; from: null; to: null; notes: [] }

type Converted = { json: string; from: OpenApiVersion; to: OpenApiVersion; notes: Note[] }

type ConvertExports = {
  memory: WebAssembly.Memory
  alloc: (len: number) => number
  free: (ptr: number, len: number) => void
  start: (ptr: number, len: number) => number
  convert: (to: number) => number
  finish: (indent: number) => number
}

const isConvertExports = (exports: WebAssembly.Exports): exports is WebAssembly.Exports & ConvertExports =>
  exports.memory instanceof WebAssembly.Memory &&
  ['alloc', 'free', 'start', 'convert', 'finish'].every(name => typeof exports[name] === 'function')

// A server that takes documents from outside checks the full shape here,
// with the schema library it has.
const isReport = (value: unknown): value is Report =>
  typeof value === 'object' && value !== null && 'error' in value && 'notes' in value

const VERSION_NUMBERS: Record<OpenApiVersion, number> = { '2.0': 20, '3.0': 30, '3.1': 31, '3.2': 32 }

export const toConverter = (module: WebAssembly.Module) => {
  const { exports } = new WebAssembly.Instance(module, {})

  if (!isConvertExports(exports)) {
    throw new Error('The module is not skmtc_convert.wasm.')
  }

  // The text of a buffer from the module: a little-endian u32 length and
  // that many bytes. `undefined` for the null pointer. Frees the buffer.
  // It reads `memory.buffer` now, after the call that made the buffer.
  const take = (ptr: number): string | undefined => {
    const at = ptr >>> 0

    if (at === 0) {
      return undefined
    }

    const len = new DataView(exports.memory.buffer).getUint32(at, true)
    const text = new TextDecoder().decode(new Uint8Array(exports.memory.buffer, at + 4, len))

    exports.free(at, len + 4)

    return text
  }

  return (document: string, to: OpenApiVersion, indent = 0): Converted => {
    const bytes = new TextEncoder().encode(document)
    const ptr = exports.alloc(bytes.byteLength) >>> 0

    // A new view: `alloc` can grow the memory.
    new Uint8Array(exports.memory.buffer, ptr, bytes.byteLength).set(bytes)

    // `start` takes the bytes over, so they are not freed here.
    const unreadable = take(exports.start(ptr, bytes.byteLength))

    if (unreadable !== undefined) {
      throw new Error(unreadable)
    }

    const report: unknown = JSON.parse(take(exports.convert(VERSION_NUMBERS[to])) ?? 'null')

    // `finish` runs also after an error, to free the document.
    const json = take(exports.finish(indent))

    if (!isReport(report) || json === undefined) {
      throw new Error('The module lost the document.')
    }

    if (report.error !== null) {
      throw new Error(report.error)
    }

    return { json, from: report.from, to: report.to, notes: report.notes }
  }
}
```

In a Cloudflare Worker, an import of a `.wasm` file gives a
`WebAssembly.Module`. Make the converter one time, outside the handler:

```ts
import module from './skmtc_convert.wasm'
import { toConverter } from './to-converter.ts'

const convert = toConverter(module)

export default {
  async fetch(request: Request): Promise<Response> {
    const source = await request.text()

    try {
      const { json, notes } = convert(source, '3.1')
      const warnings = notes.filter(({ level }) => level === 'warning').length

      return new Response(json, {
        headers: { 'content-type': 'application/json', 'x-convert-warnings': String(warnings) }
      })
    } catch (error) {
      return new Response(error instanceof Error ? error.message : String(error), { status: 422 })
    }
  }
}
```

In a Deno server, compile the file:

```ts
import { toConverter } from './to-converter.ts'

const convert = toConverter(new WebAssembly.Module(await Deno.readFile('./skmtc_convert.wasm')))

const { json, from, notes } = convert(await Deno.readTextFile('./swagger.yaml'), '3.2', 2)
```

`deno/cli/lib/convert-wasm.ts` is how the CLI calls the module.

### The native command

`src/bin/skmtc-convert.rs` is a command for tests and measurements.
`skmtc convert` is the command for users.

```sh
cargo build --release
target/release/skmtc-convert <file> --to <2.0|3.0|3.1|3.2> [--indent <spaces>]
```

It prints the converted document as JSON on stdout, and one line for each
note on stderr: `<level>: <pointer>: <message>`. The exit code is 2 for a
file that cannot be read and for a document with no version.

## Comparison with the TypeScript packages

`harness/parity.ts` compares the crate with the two TypeScript packages
that convert in this repository: `@skmtc/swagger2openapi` for 2.0 to 3.0,
and `@skmtc/openapi-down-convert` for 3.1 to 3.0. For each file it prints
whether the two documents are equal as values. The order of keys does not
count. When they are not equal, it prints the first 10 JSON pointers
where they differ, with both values.

`harness/fixtures/` has two small documents for it: a Swagger 2.0
petstore and a 3.1 petstore.

## Build and test

```sh
cargo test --release
cargo clippy --release --all-targets -- -D warnings

# A wasm build to try out. Its sum is not the one of the CLI.
cargo build --release --lib --target wasm32-unknown-unknown

# The build that the CLI ships. Needs Docker.
./build-wasm.sh

# The comparison with the TypeScript packages. Needs the native command.
cargo build --release
cd harness && deno run -A --config ../../deno/deno.json parity.ts fixtures/*.json
```

`build-wasm.sh` builds in a container, so that the bytes are the same on
every machine. It writes `target/wasm-out/skmtc_convert.wasm` and prints
the SHA-256. The `skmtc-convert` workflow runs the tests, clippy and that
script, and compares the sum with the file in `deno/cli/convert/` and
with the sum in `deno/cli/convert/README.md`.
