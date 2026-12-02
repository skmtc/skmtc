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

| Step | File | What it does |
| --- | --- | --- |
| 2.0 to 3.0 | `v2_0_to_v3_0.rs` | Follows `@skmtc/swagger2openapi`. Makes `servers` from `host`, `basePath` and `schemes`. Moves `definitions`, `parameters`, `responses` and `securityDefinitions` to `components`. Makes a `requestBody` from the `body` and `formData` parameters, and gives bodies and responses the media types of `consumes` and `produces`. Gives parameters a `schema`, and a `style` and `explode` for `collectionFormat`. |
| 3.0 to 3.1 | `v3_0_to_v3_1.rs` | Changes each schema to JSON Schema 2020-12: `nullable`, the boolean `exclusiveMinimum` and `exclusiveMaximum`, the schema `example`, and the formats `byte` and `binary`. Renames `x-webhooks` to `webhooks`. |
| 3.1 to 3.2 | `v3_1_to_v3_2.rs` | Sets the version. Moves the `x-` extensions that the 3.2 to 3.1 step writes back to their 3.2 fields, and moves `x-tagGroups` and `x-displayName` of Redoc to the tag fields `parent`, `kind` and `summary`. |
| 3.2 to 3.1 | `v3_2_to_v3_1.rs` | Moves each field that 3.1 does not have to an `x-` extension, with a warning. Some 3.2 forms have a plain 3.1 form, so they get it with an info note: the Example `dataValue` becomes `value` when there is no `value` or `externalValue`, the XML `nodeType` becomes `attribute: true` or `wrapped: true` or goes when it is the 3.1 default, and each `$ref` to `components.mediaTypes` is replaced with a copy of the entry. |
| 3.1 to 3.0 | `v3_1_to_v3_0.rs` | Follows `@skmtc/openapi-down-convert`. Changes a `type` list and `type: "null"` to one `type` and `nullable`, `const` to `enum`, `examples` to `example`, and `contentEncoding` and `contentMediaType` to `format`. Keeps the keywords that 3.0 does not have as `x-` extensions, and moves `webhooks`, `components.pathItems` and the `mutualTLS` security schemes to extensions. |
| 3.0 to 2.0 | `v3_0_to_v2_0.rs` | The inverse of 2.0 to 3.0. Keeps what has no place in 2.0 (more than one server, cookie parameters, callbacks, links, `oneOf`, `anyOf`, `not`, `nullable` and others) as `x-` extensions, with a warning. |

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

## Extensions that keep what a down step cannot say

A down step does not delete what the target version cannot say. It moves
the thing to an `x-` extension in the same object, and adds a warning. In
most cases the name of the extension is `x-` and the name of the field:
`summary` becomes `x-summary`, and `$id` becomes `x-id`.

When the object has that extension already, the steps do different
things:

- 3.2 to 3.1 replaces the old value of the extension, and its warning
  says so.
- 3.1 to 3.0 leaves the field where it is, and its warning says so.
- 3.0 to 2.0 replaces the old value of the extension with the value of
  the field. When the two values differ, its warning gives the old value.

An up step reads some of these extensions back. It moves an extension to
its field only when the field is not there, and, in the 3.1 to 3.2 step,
only when the value has the type of the field. The 3.1 to 3.2 step then
changes each local reference into a place that moved: `$ref`,
`$dynamicRef`, `operationRef`, and the `mapping` and `defaultMapping`
values of a Discriminator.

| Down step | Extensions it writes | Read back by the up step |
| --- | --- | --- |
| 3.2 to 3.1 | `x-self` (root), `x-name` (Server), `x-query` and `x-additionalOperations` (Path Item), `x-summary` (Response), `x-itemSchema`, `x-prefixEncoding`, `x-itemEncoding` (Media Type), `x-encoding`, `x-prefixEncoding`, `x-itemEncoding` (Encoding), `x-dataValue`, `x-serializedValue` (Example), `x-deprecated`, `x-oauth2MetadataUrl`, `x-deviceAuthorization` (security scheme), `x-defaultMapping` (Discriminator), `x-nodeType` (XML), `x-parent`, `x-kind` (Tag) | All of them, by the 3.1 to 3.2 step. An example with `value` and `x-serializedValue` gets `dataValue` and `serializedValue`, because 3.2 does not allow `serializedValue` next to `value`. |
| 3.2 to 3.1 | The tag `summary` as `x-displayName`, the name that Redoc reads, or as `x-summary` when the tag has `x-displayName` already | Yes: `x-summary` first, then `x-displayName`. |
| 3.2 to 3.1 | `style: cookie` as `x-style`, and the parameter gets the default style | Yes, for a parameter with `in: cookie`. |
| 3.2 to 3.1 | Parameters with `in: querystring` move out of `parameters` to `x-querystring-parameters` of the same object, or of `components` | Yes. A `$ref` to a moved component points to its new place again. |
| 3.2 to 3.1 | `components.mediaTypes` as `components.x-mediaTypes`. Each `$ref` to an entry gets a copy of the entry | Yes for `components.mediaTypes`. The copies stay copies, and do not become a `$ref` again. |
| 3.2 to 3.1 | The `description` of a Media Type as `x-description`, and a `discriminator` with no `propertyName` as `x-discriminator` of the schema | Yes, when the `x-discriminator` has `mapping` or `x-defaultMapping`. An empty `x-discriminator`, or one with only extensions, stays. An `x-discriminator` with `propertyName` stays too: the 3.0 to 2.0 step writes that form. |
| 3.2 to 3.1 | No extension: the Example `dataValue` as `value`, and the XML `nodeType` as `attribute: true`, `wrapped: true` or nothing | `attribute: true`, and `wrapped: true` of an array, become `nodeType` again. `value` stays `value` when the example has no `x-serializedValue`. A `nodeType` that went does not come back. |
| 3.1 to 3.0 | The 2020-12 schema keywords: `$id`, `$anchor`, `$dynamicAnchor`, `$dynamicRef`, `$vocabulary`, `$defs`, `unevaluatedProperties`, `unevaluatedItems`, `patternProperties`, `propertyNames`, `prefixItems`, `contains`, `minContains`, `maxContains`, `if`, `then`, `else`, `dependentSchemas`, `dependentRequired`, `contentSchema`, `$comment` (as `x-comment`), the other `examples` (as `x-examples`), and `contentEncoding` and `contentMediaType` with no 3.0 format | No. |
| 3.1 to 3.0 | `jsonSchemaDialect`, `info.summary`, `license.identifier`, `components.pathItems`, the `summary` and `description` next to a `$ref`, and the `mutualTLS` schemes as `components.x-securitySchemes`. The `security` requirements as they were, as `x-security`, when the step takes a `mutualTLS` scheme or the roles of a scheme out of them | No. |
| 3.1 to 3.0 | `webhooks` as `x-webhooks` | Yes, by the 3.0 to 3.1 step. Each `$ref` to `#/x-webhooks` changes too. |
| 3.0 to 2.0 | `servers` as `x-servers`, when `host` and `basePath` cannot say them | Yes, by the 2.0 to 3.0 step. |
| 3.0 to 2.0 | `nullable`, `oneOf`, `anyOf` and `not` of a schema as `x-nullable`, `x-oneOf`, `x-anyOf` and `x-not` | Yes. |
| 3.0 to 2.0 | `deprecated` and `example` of a parameter as `x-deprecated` and `x-example` | Yes. |
| 3.0 to 2.0 | `summary`, `description` and `trace` of a Path Item as `x-summary`, `x-description` and `x-trace` | Yes. |
| 3.0 to 2.0 | The name of a body parameter in `x-codegen-request-body-name`, the extension of OpenAPI Generator | Yes: the 2.0 to 3.0 step writes it, and the 3.0 to 2.0 step reads it. |
| 3.0 to 2.0 | `x-components` (the components with no place in `definitions`, `parameters`, `responses` or `securityDefinitions`), `x-requestBody`, `x-content`, `x-callbacks`, `x-links`, `x-cookie-parameters`, `x-ignored-parameters` (the header parameters `Accept`, `Content-Type` and `Authorization`), `x-ignored-headers` (the response header `Content-Type`), `x-security`, `x-deprecated` and `x-discriminator` of a schema, `x-schema`, `x-style`, `x-explode`, `x-allowReserved`, `x-required`, `x-examples`, `x-writeOnly`, `x-bearerFormat`, `x-refreshUrl`, `x-flows`, `x-discriminator-mapping` | No. |

"No" means that a document that goes down and then up keeps the thing in
the extension, and does not get the field back.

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

To put a new build into the CLI, run `deno task wasm-sync skmtc-convert` in
`deno/`. It runs `build-wasm.sh`, copies the module to `deno/cli/convert/`
and writes its size and sum in `deno/cli/convert/README.md`. Then run the
tests that `deno/cli/convert/README.md` names.
