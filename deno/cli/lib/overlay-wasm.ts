import * as v from 'valibot'
// The code that applies overlays: a wasm build of `skmtc-overlays/` at the
// root of the repository. `overlays/README.md` says which build this is.
// It also reads YAML for the CLI. Only `lib/overlay-headless.ts` and
// `lib/read-document.ts` reach this module, each through an `import()`, so
// a run with a JSON document and no overlays does not load it.
import { alloc, apply, finish, free, memory, start } from '@/overlays/skmtc_overlays.wasm'

/** What one action of an overlay did. */
const overlayActionReport = v.object({
  /** The `target` of the action. */
  target: v.string(),
  /** How many values the target matched. */
  matches: v.number(),
  /** Why the action failed. It changed nothing. */
  error: v.nullable(v.string()),
  /** Why an action that did not fail changed nothing. */
  warning: v.nullable(v.string())
})

/** What one Overlay document did. */
const overlayReport = v.object({
  /** Why no action ran: the text is not JSON or YAML, or not an Overlay. */
  error: v.nullable(v.string()),
  actions: v.array(overlayActionReport)
})

export type OverlayActionReport = v.InferOutput<typeof overlayActionReport>
export type OverlayReport = v.InferOutput<typeof overlayReport>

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

const GONE = 'The module that applies overlays lost the document. Run the command again.'

type ApplyOverlayTextsArgs = {
  /** The OpenAPI document: JSON or YAML. */
  document: string
  /** The Overlay documents, JSON or YAML, in the order to apply them. */
  overlays: string[]
  /** The spaces for each level of the JSON. 0 for one line. */
  indent: number
}

export type AppliedOverlayTexts = {
  /** The document after the overlays, as JSON. */
  json: string
  /** One report for each overlay, in the same order. */
  reports: OverlayReport[]
}

/**
 * The document as JSON, on one line. YAML is read as YAML 1.2. For a
 * document that cannot be read, the result is the reason.
 */
export const toJsonText = (document: string): { json: string } | { error: string } => {
  const error = take(start(...give(document)))

  if (error !== undefined) {
    return { error }
  }

  const json = take(finish(0))

  return json === undefined ? { error: GONE } : { json }
}

/**
 * Applies each overlay to the document, in order. An overlay or an action
 * that fails changes nothing and says why in its report: the caller decides
 * what that means. For a document that cannot be read, the result is the
 * reason.
 */
export const applyOverlayTexts = ({
  document,
  overlays,
  indent
}: ApplyOverlayTextsArgs): AppliedOverlayTexts | { error: string } => {
  const error = take(start(...give(document)))

  if (error !== undefined) {
    return { error }
  }

  const reports: OverlayReport[] = []

  for (const overlay of overlays) {
    const report = take(apply(...give(overlay)))

    // Null: the module has no document. That is so after a trap in an
    // earlier call, in a process that lives on, such as `skmtc generate --watch`.
    if (report === undefined) {
      return { error: GONE }
    }

    reports.push(v.parse(overlayReport, JSON.parse(report)))
  }

  const json = take(finish(indent))

  return json === undefined ? { error: GONE } : { json, reports }
}
