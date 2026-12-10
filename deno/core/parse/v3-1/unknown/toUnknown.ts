import { isJsonValue, isNonNullJsonValue, type JsonValue } from '@/types/JsonValue.ts'
import { Maybe } from '@/dsl/Nothing.ts'
import { parseExample } from '@/parse/v3-1/_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-1/_helpers/parseExamples.ts'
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
  const { const: unparsedConst, enum: unparsedEnum, ...withoutConst }: OpenAPIV3.SchemaObject & { const?: unknown } =
    value
  const hasConst = 'const' in value

  // `normalizeSchemaShape` set `enum` to the one value of a `const`, so it says
  // nothing more. With no `const`, an `enum` stays, to be reported.
  const keywords: OpenAPIV3.SchemaObject =
    hasConst || unparsedEnum === undefined ? withoutConst : { ...withoutConst, enum: unparsedEnum }

  const {
    type: _type,
    title,
    description,
    example: unparsedExample,
    examples: unparsedExamples,
    nullable,
    ...skipped
  }: OpenAPIV3.SchemaObject & { examples?: unknown } = keywords

  const constValue = hasConst ? parseUnknownConst({ value: unparsedConst, parent: value, context, stackTrail }) : undefined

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
          examples: Maybe.fromUndefined(examples),
          const: Maybe.fromUndefined(constValue)
        },
        context
      )
  )
}

type ParseUnknownConstArgs = {
  value: unknown
  parent: unknown
  context: ParseContextType
  stackTrail: StackTrail
}

/**
 * The `const` of a schema with no type: any JSON value, `null` too. A value
 * that is not JSON is removed, as `parseEnum` removes an enum member.
 */
const parseUnknownConst = ({ value, parent, context, stackTrail }: ParseUnknownConstArgs): JsonValue | undefined => {
  if (isJsonValue(value)) {
    return value
  }

  context.logIssue({
    key: 'const',
    level: 'warning',
    message: `Removed invalid const. Expected a JSON value, got: ${value}`,
    parent,
    stackTrail,
    type: 'INVALID_ENUM'
  })

  return undefined
}
