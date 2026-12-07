import type { toV3Document } from '@skmtc/convert'

/**
 * How the CLI reads the text of an OpenAPI document. Each command that
 * reads a document uses it, with or without overlays, so one document has
 * the same values in each of them.
 *
 * JSON is read with `JSON.parse`. YAML is read as YAML 1.2 by the module
 * that applies overlays (`skmtc-overlays/src/yaml.rs` at the root of the
 * repository), which gives the document as JSON. So an OpenAPI document in
 * YAML has what JSON has: `2024-01-15` with no quotes is a string, `017` is
 * 17, and `.inf` and `.nan` are `null`.
 */

/** An OpenAPI document as an object: what `toV3Document` takes. */
export type OasDocument = Parameters<typeof toV3Document>[0]

/** Why the text is not a document. */
export class DocumentError extends Error {}

/** Text that starts with `{` is JSON, and every other text is YAML. */
export const isJsonText = (text: string): boolean => text.trimStart().startsWith('{')

/**
 * The value of a document. Throws a `SyntaxError` for JSON that
 * `JSON.parse` refuses, and a `DocumentError` for YAML that cannot be read,
 * with the reason and its line.
 */
export const readDocument = async (text: string): Promise<unknown> => {
  if (isJsonText(text)) {
    return JSON.parse(text)
  }

  // Here, not at the top of the file: a run with a JSON document does not
  // load the wasm module.
  const { toJsonText } = await import('@/lib/overlay-wasm.ts')

  const read = toJsonText(text)

  if ('error' in read) {
    throw new DocumentError(read.error)
  }

  return JSON.parse(read.json)
}

/** Whether a value is an object with an `openapi` or a `swagger` field. */
export const isOasDocument = (value: unknown): value is OasDocument =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && ('openapi' in value || 'swagger' in value)
