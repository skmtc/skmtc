import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toSchemaV3 } from '@/parse/v3-1/schema/toSchemasV3.ts'
import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import type { WrittenAdditionalProperties } from '@/oas/object/writtenAdditionalProperties.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

export type ToAdditionalPropertiesV3Args = {
  additionalProperties: boolean | OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

/** `additionalProperties` as the document writes it, with its schema parsed. */
export const toAdditionalPropertiesV3 = ({
  additionalProperties,
  stackTrail,
  context
}: ToAdditionalPropertiesV3Args): Maybe<WrittenAdditionalProperties> => {
  if (typeof additionalProperties === 'boolean') {
    return new Present(additionalProperties)
  }

  if (additionalProperties === undefined) {
    return nothing
  }

  return new Present(
    context.extractSchema({
      value: toSchemaV3({ schema: additionalProperties, stackTrail, context }),
      schema: additionalProperties,
      stackTrail
    })
  )
}
