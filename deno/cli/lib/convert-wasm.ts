import * as v from 'valibot'
// The code that converts a document: a wasm build of `skmtc-convert/` at the
// root of the repository. `convert/README.md` says which build this is.
// Only `lib/convert-headless.ts` reaches this module, through an `import()`,
// so no other command loads it.
import { alloc, convert, finish, free, memory, start } from '@/convert/skmtc_convert.wasm'

const openApiVersion = v.picklist(['2.0', '3.0', '3.1', '3.2'])

/** One thing a conversion did that the reader must know. */
const convertNote = v.object({
  /** `warning`: something of the source is lost, or is kept only as an `x-` extension. */
  level: v.picklist(['info', 'warning']),
  /** Where in the document, as a JSON pointer such as `#/paths/~1pets/get`. */
  pointer: v.string(),
  message: v.string()
})

/** What the module says about one conversion. */
const convertReport = v.object({
  /** Why nothing was converted: the document does not say which version it has. */
  error: v.nullable(v.string()),
  from: v.nullable(openApiVersion),
  to: v.nullable(openApiVersion),
  notes: v.array(convertNote)
})

export type OpenApiVersion = v.InferOutput<typeof openApiVersion>
export type ConvertNote = v.InferOutput<typeof convertNote>

/** The number that the module takes for each version. */
const VERSION_NUMBERS: Record<OpenApiVersion, number> = {
  '2.0': 20,
  '3.0': 30,
  '3.1': 31,
  '3.2': 32
}

/**
 * Copies `text` into the module's memory. The module takes the bytes over,
 * so they are not freed here. A view for each write: `memory.buffer` is a new
 * object after the memory grows.
 */
const give = (text: string): [address: number, length: number] => {
  const bytes = new TextEncoder().encode(text)
  // Unsigned: `alloc` answers with an i32, which is negative above 2 GiB.
  const address = alloc(bytes.byteLength) >>> 0

  new Uint8Array(memory.buffer, address, bytes.byteLength).set(bytes)

  return [address, bytes.byteLength]
}

/**
 * The text of an answer: a little-endian u32 length and that many bytes.
 * `undefined` for the null pointer. Frees the answer.
 */
const take = (address: number): string | undefined => {
  const at = address >>> 0

  if (at === 0) {
    return undefined
  }

  const length = new DataView(memory.buffer).getUint32(at, true)
  const text = new TextDecoder().decode(new Uint8Array(memory.buffer, at + 4, length))

  free(at, length + 4)

  return text
}

const GONE = 'The module that converts documents lost the document. Run the command again.'

type ConvertTextArgs = {
  /** The OpenAPI document: JSON or YAML. */
  document: string
  /** The version to convert to. */
  to: OpenApiVersion
  /** The spaces for each level of the JSON. 0 for one line. */
  indent: number
}

export type ConvertedText = {
  /** The document in the version `to`, as JSON. */
  json: string
  /** The version that the document had. */
  from: OpenApiVersion
  to: OpenApiVersion
  /** What each step says, in the order of the steps. */
  notes: ConvertNote[]
}

/**
 * Converts the document to the version `to`. For a document that cannot be
 * read, or that does not say which version it has, the result is the reason.
 */
export const convertText = ({ document, to, indent }: ConvertTextArgs): ConvertedText | { error: string } => {
  const error = take(start(...give(document)))

  if (error !== undefined) {
    return { error }
  }

  const answer = take(convert(VERSION_NUMBERS[to]))

  // Null: the module has no document. That is so after a trap in an
  // earlier call, in a process that lives on.
  if (answer === undefined) {
    return { error: GONE }
  }

  const report = v.parse(convertReport, JSON.parse(answer))

  // The module keeps the document after a conversion that failed, so
  // `finish` runs each time, to free it.
  const json = take(finish(indent))

  if (report.error !== null) {
    return { error: report.error }
  }

  if (json === undefined || report.from === null || report.to === null) {
    return { error: GONE }
  }

  return { json, from: report.from, to: report.to, notes: report.notes }
}
