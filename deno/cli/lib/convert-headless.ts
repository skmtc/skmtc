// Types only: the module with the wasm build is loaded in `convertDocument`.
import type { ConvertNote, OpenApiVersion } from '@/lib/convert-wasm.ts'
import { fromModuleJson, toModuleDocument } from '@/lib/module-document.ts'
import type { ModuleDocument } from '@/lib/module-document.ts'

/**
 * Conversion without flags and printing: takes an OpenAPI document from one
 * version of OpenAPI to another. `skmtc convert` uses it.
 */

/** Why the document was not converted. */
export class ConvertError extends Error {}

/** The versions that a document can have, and can be converted to. */
export const OPENAPI_VERSIONS = ['2.0', '3.0', '3.1', '3.2'] as const

export type { ConvertNote, OpenApiVersion }

export type ConvertedDocument = {
  /**
   * The document in the version `to`, as JSON. A date of a YAML document is
   * its ISO text here, and `.inf` and `.nan` are `null`, as in
   * `JSON.stringify`.
   */
  json: string
  /**
   * The document as a value, with its dates as `Date` and with `Infinity`
   * and `NaN`, when it is a YAML document that has one of them. `undefined`
   * for every other document: `json` then says all of it.
   */
  typed: unknown
  /** The version that the document had. */
  from: OpenApiVersion
  to: OpenApiVersion
  /**
   * What the conversion did that the reader must know, in the order of the
   * steps. A note of level `warning` is for something that was lost.
   */
  notes: ConvertNote[]
}

/**
 * The version for what a user wrote: `3.1`, a full version such as `3.0.3`,
 * and `2` and `3` for 2.0 and 3.0. `undefined` for every other text.
 */
export const toOpenApiVersion = (text: string): OpenApiVersion | undefined => {
  const [major, minor = '0', ...rest] = text.trim().split('.')

  // `3.0.3` and no more parts than that, each part a number.
  if (rest.length > 1 || ![major, minor, ...rest].every(part => /^\d+$/.test(part))) {
    return undefined
  }

  return OPENAPI_VERSIONS.find(version => version === `${major}.${minor}`)
}

/** `toModuleDocument`, with a `ConvertError` for YAML that cannot be read. */
const toConvertDocument = (document: string): ModuleDocument => {
  try {
    return toModuleDocument(document)
  } catch (error) {
    throw new ConvertError(
      `could not convert the document: it cannot be read: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

type ConvertDocumentArgs = {
  /** The OpenAPI document: JSON or YAML. */
  document: string
  /** The version to convert to. */
  to: OpenApiVersion
  /** The spaces for each level of the JSON. 0, the default, for one line. */
  indent?: number
}

/**
 * Converts the document to the version `to`. A document that has that
 * version already comes back with no change. Throws a `ConvertError` for a
 * document with a syntax error, and for one that does not say which version
 * it has.
 */
export const convertDocument = async ({
  document,
  to,
  indent = 0
}: ConvertDocumentArgs): Promise<ConvertedDocument> => {
  // Here, not at the top of the file: only a conversion loads the wasm module.
  const { convertText } = await import('@/lib/convert-wasm.ts')

  const { text, marked } = toConvertDocument(document)

  const converted = convertText({ document: text, to, indent })

  if ('error' in converted) {
    throw new ConvertError(`could not convert the document: ${converted.error}`)
  }

  return {
    ...fromModuleJson({ json: converted.json, marked, indent }),
    from: converted.from,
    to: converted.to,
    notes: converted.notes
  }
}
