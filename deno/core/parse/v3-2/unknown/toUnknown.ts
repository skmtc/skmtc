import { isNonNullJsonValue } from '@/types/JsonValue.ts'
import { Maybe } from '@/dsl/Nothing.ts'
import { parseExample } from '@/parse/v3-2/_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

export type ToUnknownArgs = {
  value: OpenAPIV3.SchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

export const toUnknown = ({ value, stackTrail, context }: ToUnknownArgs): OasUnknown => {
  const {
    type: _type,
    title,
    description,
    example: unparsedExample,
    examples: unparsedExamples,
    nullable,
    ...skipped
  }: OpenAPIV3.SchemaObject & { examples?: unknown } = value

  const examples = parseExamples({ value: unparsedExamples, parent: value, context, stackTrail })

  // A schema with no type takes any value, `null` too. The value must be JSON.
  const example = parseExample({
    value: unparsedExample,
    context,
    parent: value,
    nullable: true,
    check: isNonNullJsonValue,
    toMessage: item => `Removed invalid example. Expected a JSON value, got: ${item}`,
    stackTrail
  })

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: value,
    context,
    stackTrail,
    parentType: 'schema:unknown'
  })

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasUnknown(
        {
          title: toProse(title),
          description: toProse(description),
          nullable,
          extensionFields,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples)
        },
        context
      )
  )
}
