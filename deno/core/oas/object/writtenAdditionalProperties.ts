import { type Maybe, Present } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'

/** `additionalProperties` as a document writes it, with its schema parsed. */
export type WrittenAdditionalProperties = boolean | OasFlatSchema | OasRef<'schema'>

/**
 * Key of the boolean that the document wrote for `additionalProperties`. A
 * symbol, so it stays out of `Object.keys` and `JSON.stringify`.
 */
export const writtenBoolean: unique symbol = Symbol('writtenBoolean')

/**
 * The boolean that the document wrote for `additionalProperties`, or
 * `undefined` for a schema and for no keyword. The field of an `OasObject`
 * reads `false` as no keyword and `true` as a schema of any value.
 */
export type HasWrittenBoolean = { readonly [writtenBoolean]: boolean | undefined }

/** An object schema, as far as its `additionalProperties` goes. */
type AdditionalPropertiesNode = HasWrittenBoolean & {
  readonly additionalProperties: Maybe<OasFlatSchema | OasRef<'schema'>>
}

/**
 * The `additionalProperties` as it was written. For code that writes an
 * object out again or compares it. All other code reads the field.
 */
export const toWrittenAdditionalProperties = (
  node: AdditionalPropertiesNode
): Maybe<WrittenAdditionalProperties> => {
  const written = node[writtenBoolean]

  return written === undefined ? node.additionalProperties : new Present(written)
}
