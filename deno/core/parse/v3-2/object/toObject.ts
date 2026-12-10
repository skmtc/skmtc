import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { toOptionalSchemasV3 } from '../schema/toSchemasV3.ts'
import { toAdditionalPropertiesV3 } from './toAdditionalPropertiesV3.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { parseNullable } from '../_helpers/parseNullable.ts'
import { parseEnum } from '../_helpers/parseEnum.ts'
import { parseExample } from '../_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { parseConst } from '@/parse/v3-2/_helpers/parseConst.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { parseDefault } from '../_helpers/parseDefault.ts'
import { toExternalDocs } from '../externalDocs/toExternalDocs.ts'

import type { StackTrail } from '@/context/StackTrail.ts'

export type ToObjectArgs = {
  value: OpenAPIV3.SchemaObject
  context: ParseContextType
  stackTrail: StackTrail
}

export const toObject = ({ value, context, stackTrail }: ToObjectArgs): OasObject => {
  const { nullable, value: valueWithoutNullable } = parseNullable({
    value,
    context,
    stackTrail
  })

  const { examples: unparsedExamples, ...valueWithoutExamples }: typeof valueWithoutNullable & { examples?: unknown } =
    valueWithoutNullable

  const examples = parseExamples({ value: unparsedExamples, parent: valueWithoutNullable, context, stackTrail })

  const { const: unparsedConst, ...valueWithoutConst }: typeof valueWithoutExamples & { const?: unknown } =
    valueWithoutExamples

  const { example: unparsedExample, ...valueWithoutExample } = valueWithoutConst

  const example = parseExample({
    value: unparsedExample,
    context,
    parent: valueWithoutNullable,
    nullable,
    check: isObject,
    toMessage: item => `Removed invalid example. Expected "object", got: ${item}`,
    stackTrail
  })

  const { enum: unparsedEnums, ...valueWithoutEnums } = valueWithoutExample

  const enums = parseEnum({
    value: unparsedEnums,
    nullable,
    parent: valueWithoutExample,
    context,
    stackTrail,
    check: isObject,
    toMessage: item => `Removed invalid enum. Expected "object", got: ${item}`
  })

  // `normalizeSchemaShape` set `enum` to the one value of a `const`, so it is checked as the enum is.
  const constValue = parseConst({ value: unparsedConst, enums, check: isObject })

  const { default: unparsedDefaultValue, ...valueWithoutDefault } = valueWithoutEnums

  const defaultValue = parseDefault({
    value: unparsedDefaultValue,
    context,
    parent: valueWithoutEnums,
    nullable,
    check: isObject,
    toMessage: item => `Removed invalid default. Expected "object", got: ${item}`,
    stackTrail
  })

  return toParsedObject({
    context,
    nullable,
    example,
    examples,
    const: constValue,
    enums,
    defaultValue,
    value: valueWithoutDefault,
    stackTrail
  })
}

type ToParsedObjectArgs<Nullable extends boolean | undefined> = {
  value: Omit<OpenAPIV3.SchemaObject, 'nullable' | 'example' | 'enums' | 'default'>
  stackTrail: StackTrail
  context: ParseContextType
  nullable: Nullable
  example: (Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>) | undefined
  /** The schema\'s `const`, parsed; left out when it has none. */
  const?: (Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>) | undefined
  /** The schema's `examples` entries, parsed; left out when it has none. */
  examples?: JsonValue[]
  enums: (Nullable extends true ? (Record<string, unknown> | null)[] : Record<string, unknown>[]) | undefined
  defaultValue: (Nullable extends true ? Record<string, unknown> | null : Record<string, unknown>) | undefined
}

const toParsedObject = <Nullable extends boolean | undefined>({
  context,
  stackTrail,
  nullable,
  example,
  examples,
  const: constValue,
  enums,
  defaultValue,
  value
}: ToParsedObjectArgs<Nullable>): OasObject<Nullable> => {
  const {
    type: _type,
    title,
    description,
    externalDocs,
    deprecated,
    properties,
    required,
    maxProperties,
    minProperties,
    additionalProperties,
    readOnly,
    writeOnly,
    ...skipped
  } = value

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: value,
    context,
    stackTrail,
    parentType: 'schema:object'
  })

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasObject<Nullable>(
        {
          title: toProse(title),
          description: toProse(description),
          externalDocs: stackTrail.trace('externalDocs', st =>
            toExternalDocs({ externalDocs, stackTrail: st, context })
          ),
          nullable,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          const: Maybe.fromUndefined(constValue),
          enums: Maybe.fromUndefined(enums),
          properties: stackTrail.trace('properties', st =>
            toOptionalSchemasV3({
              schemas: properties,
              stackTrail: st,
              context
            })
          ),
          required,
          maxProperties: Maybe.fromUndefined(maxProperties),
          minProperties: Maybe.fromUndefined(minProperties),
          additionalProperties: stackTrail.trace('additionalProperties', st =>
            toAdditionalPropertiesV3({ additionalProperties, stackTrail: st, context })
          ),
          extensionFields,
          default: Maybe.fromUndefined(defaultValue),
          deprecated,
          readOnly,
          writeOnly
        },
        context
      )
  )
}

const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
