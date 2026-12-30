import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { type HasWrittenBoolean, type WrittenAdditionalProperties, writtenBoolean } from '@/oas/object/writtenAdditionalProperties.ts'

/** What an `OasObject` holds for `additionalProperties`: the field, and the boolean that the document wrote. */
export type AdditionalPropertiesFields = HasWrittenBoolean & {
  additionalProperties: Maybe<OasFlatSchema | OasRef<'schema'>>
}

type ToAdditionalPropertiesArgs = {
  written: Maybe<WrittenAdditionalProperties>
  /** The position of the schema that `true` gives. */
  stackTrail: StackTrail
}

/**
 * The fields of an `OasObject` for `additionalProperties` as a document
 * writes it. `false` allows no other key, so it gives `nothing`, as no
 * keyword does. `true` allows any value, so it gives an `OasUnknown`, as an
 * empty schema does.
 */
export const toAdditionalProperties = ({ written, stackTrail }: ToAdditionalPropertiesArgs): AdditionalPropertiesFields => {
  const value = written.valueOr(undefined)

  switch (value) {
    case undefined:
      return { additionalProperties: nothing, [writtenBoolean]: undefined }
    case false:
      return { additionalProperties: nothing, [writtenBoolean]: false }
    case true:
      return { additionalProperties: new Present(toAnyValue(stackTrail)), [writtenBoolean]: true }
    default:
      return { additionalProperties: new Present(value), [writtenBoolean]: undefined }
  }
}

/** The schema of any value, at `stackTrail`. */
const toAnyValue = (stackTrail: StackTrail): OasUnknown => {
  const anyValue = new OasUnknown({ title: nothing, description: nothing, example: nothing })
  anyValue.stackTrail = stackTrail

  return anyValue
}
