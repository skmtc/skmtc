// One measurement: applies the overlays to a document with one of the two
// implementations, and prints a line of JSON with the times and a sum of
// the result. `bench.ts` runs this in a process of its own for each case, so
// a slow case can be stopped.
//
// usage: deno run -A --config ../../deno/deno.json bench-one.ts <ts|wasm> <document> <overlay> [...]
import { stringToSchema } from '../../deno/convert/toV3Document.ts'
import { applyOverlay, type JsonValue, type Overlay } from '../../deno/openapi-overlays/mod.ts'

const RUNS = 5

const [implementation, documentPath, ...overlayPaths] = Deno.args

const source = await Deno.readTextFile(documentPath)
const overlays = await Promise.all(overlayPaths.map(path => Deno.readTextFile(path)))

type Wasm = {
  memory: WebAssembly.Memory
  alloc: (length: number) => number
  free: (address: number, length: number) => void
  /** Null, or a buffer with the reason that the document cannot be read. */
  start: (address: number, length: number) => number
  apply: (address: number, length: number) => number
  finish: (indent: number) => number
}

/** Whether the exports of a module are those that this file calls. */
const isWasm = (exports: WebAssembly.Exports | Wasm): exports is Wasm =>
  exports.memory instanceof WebAssembly.Memory &&
  [exports.alloc, exports.free, exports.start, exports.apply, exports.finish].every(
    member => typeof member === 'function'
  )

const loadWasm = async (): Promise<Wasm> => {
  const { instance } = await WebAssembly.instantiate(
    await Deno.readFile(
      new URL('../target/wasm32-unknown-unknown/release/skmtc_overlays.wasm', import.meta.url)
    )
  )

  if (!isWasm(instance.exports)) {
    throw new Error('skmtc_overlays.wasm does not have the exports that the benchmark calls')
  }

  return instance.exports
}

const loadStarted = performance.now()

const wasm = implementation === 'wasm' ? await loadWasm() : undefined

const loadMs = performance.now() - loadStarted

// `stringToSchema` gives the type of an OpenAPI document. `applyOverlay`
// takes any JSON value, and an Overlay for the other argument.
const isJsonValue = (value: unknown): value is JsonValue => typeof value === 'object'

const isOverlay = (value: unknown): value is Overlay => typeof value === 'object' && value !== null

const parse = (text: string): JsonValue => {
  const value: unknown = stringToSchema(text)

  if (!isJsonValue(value)) {
    throw new Error('the document is not an object')
  }

  return value
}

const parseOverlay = (text: string): Overlay => {
  const value: unknown = stringToSchema(text)

  if (!isOverlay(value)) {
    throw new Error('the overlay is not an object')
  }

  return value
}

const give = (wasm: Wasm, text: string): [number, number] => {
  const bytes = new TextEncoder().encode(text)
  const address = wasm.alloc(bytes.byteLength) >>> 0

  new Uint8Array(wasm.memory.buffer, address, bytes.byteLength).set(bytes)

  return [address, bytes.byteLength]
}

const take = (wasm: Wasm, address: number): string => {
  const at = address >>> 0
  const length = new DataView(wasm.memory.buffer).getUint32(at, true)
  const text = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, at + 4, length))

  wasm.free(at, length + 4)

  return text
}

/** What the CLI has today: it parses the text, then changes the object. */
const withTypeScript = (): unknown => {
  // Strict: an action that fails throws, the process ends with an error and
  // the table says `fails`. Without it the package prints the error and goes
  // on, and a run that applied nothing would look like a fast one.
  const result = overlays.reduce<JsonValue>(
    (document, overlay) => applyOverlay(document, parseOverlay(overlay), { strict: true }),
    parse(source)
  )

  return result
}

/**
 * The document as the CLI gives it to the module (`toModuleDocument` in
 * `deno/cli/lib/overlay-headless.ts`): JSON as it is, and YAML read with the
 * parser of a run with no overlays, as JSON.
 */
const toModuleDocument = (document: string): string =>
  document.trimStart().startsWith('{') ? document : JSON.stringify(stringToSchema(document))

/** The wasm module changes the text, and the host parses the JSON it gives. */
const withWasm = (wasm: Wasm): unknown => {
  const unreadable = wasm.start(...give(wasm, toModuleDocument(source)))

  if (unreadable !== 0) {
    throw new Error(take(wasm, unreadable))
  }

  overlays.forEach(overlay => take(wasm, wasm.apply(...give(wasm, overlay))))

  return JSON.parse(take(wasm, wasm.finish(0)))
}

const run = (): unknown => (wasm === undefined ? withTypeScript() : withWasm(wasm))

/** The same text for the same value, whatever the order of the keys. */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonical)
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, child]) => [key, canonical(child)])
    )
  }

  return value
}

const runs = Array.from({ length: RUNS }, () => {
  const started = performance.now()
  const result = run()

  return { result, ms: performance.now() - started }
})

const times = runs.map(({ ms }) => ms)

const digest = await crypto.subtle.digest(
  'SHA-256',
  new TextEncoder().encode(JSON.stringify(canonical(runs[0].result)))
)

const median = times.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)]

console.log(
  JSON.stringify({
    medianMs: median,
    firstMs: times[0],
    loadMs,
    sum: Array.from(new Uint8Array(digest).slice(0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
  })
)
