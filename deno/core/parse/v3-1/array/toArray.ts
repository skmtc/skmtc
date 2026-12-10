import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { OasArray } from '@/oas/array/Array.ts'
import { toSchemaV3 } from '@/parse/v3-1/schema/toSchemasV3.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { parseNullable } from '../_helpers/parseNullable.ts'
import { parseEnum } from '../_helpers/parseEnum.ts'
import { parseExample } from '../_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-1/_helpers/parseExamples.ts'
import { parseConst } from '@/parse/v3-1/_helpers/parseConst.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { parseDefault } from '../_helpers/parseDefault.ts'
import * as v from 'valibot'
import { oasArrayDataWithoutItems } from '@/oas/array/array-types.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

export type ToArrayArgs = {
  value: OpenAPIV3.ArraySchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Transforms an OpenAPI v3 array schema object into an internal OAS array representation.
 *
 * This function processes OpenAPI array schemas by extracting and parsing nullable values,
 * examples, enumerations, and default values. It handles the complete transformation from
 * raw OpenAPI JSON to the SKMTC internal array representation with proper type safety.
 *
 * The transformation follows a pipeline approach:
 * 1. Parse nullable flag and extract base value
 * 2. Parse example values with nullable support
 * 3. Parse enumeration constraints
 * 4. Parse default values
 * 5. Create final OasArray instance
 *
 * @param args - Transformation arguments
 * @param args.value - The OpenAPI v3 array schema object to transform
 * @param args.context - Parse context providing utilities and tracing
 * @returns Transformed OAS array object with parsed properties
 *
 * @example Basic array transformation
 * ```typescript
 * import { toArray } from '@skmtc/core';
 *
 * const openApiArray = {
 *   type: 'array',
 *   items: { type: 'string' },
 *   maxItems: 10,
 *   uniqueItems: true
 * };
 *
 * const oasArray = toArray({
 *   value: openApiArray,
 *   context: parseContext
 * });
 *
 * console.log(oasArray.maxItems); // 10
 * console.log(oasArray.uniqueItems); // true
 * ```
 *
 * @example Array with nullable and examples
 * ```typescript
 * const complexArray = {
 *   type: 'array',
 *   items: { type: 'number' },
 *   nullable: true,
 *   example: [1, 2, 3],
 *   default: [],
 *   enum: [[1, 2], [3, 4], null]
 * };
 *
 * const oasArray = toArray({
 *   value: complexArray,
 *   context: parseContext
 * });
 *
 * console.log(oasArray.nullable); // true
 * console.log(oasArray.example); // [1, 2, 3]
 * ```
 */
export const toArray = ({ value, context, stackTrail }: ToArrayArgs): OasArray => {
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
    check: isArray,
    toMessage: item => `Removed invalid example. Expected "array", got: ${item}`,
    stackTrail
  })

  const { enum: unparsedEnums, ...valueWithoutEnums } = valueWithoutExample

  const enums = parseEnum({
    value: unparsedEnums,
    nullable,
    stackTrail,
    parent: valueWithoutExample,
    context,
    check: Array.isArray,
    toMessage: item => `Removed invalid enum. Expected "array", got: ${item}`
  })

  // `normalizeSchemaShape` set `enum` to the one value of a `const`, so it is checked as the enum is.
  const constValue = parseConst({ value: unparsedConst, enums, check: isArray })

  const { default: unparsedDefaultValue, ...valueWithoutDefault } = valueWithoutEnums

  const defaultValue = parseDefault({
    value: unparsedDefaultValue,
    context,
    parent: valueWithoutEnums,
    nullable,
    check: isArray,
    toMessage: item => `Removed invalid default. Expected "array", got: ${item}`,
    stackTrail
  })

  return toParsedArray({
    context,
    nullable,
    example,
    examples,
    const: constValue,
    enums,
    defaultValue,
    stackTrail,
    value: valueWithoutDefault as Omit<
      OpenAPIV3.ArraySchemaObject,
      'nullable' | 'example' | 'enums' | 'default'
    >
  })
}

type ToParsedArrayArgs<Nullable extends boolean | undefined> = {
  value: Omit<OpenAPIV3.ArraySchemaObject, 'nullable' | 'example' | 'enums' | 'default'>
  stackTrail: StackTrail
  context: ParseContextType
  nullable: Nullable
  example: (Nullable extends true ? unknown[] | null : unknown[]) | undefined
  /** The schema\'s `const`, parsed; left out when it has none. */
  const?: (Nullable extends true ? unknown[] | null : unknown[]) | undefined
  /** The schema's `examples` entries, parsed; left out when it has none. */
  examples?: JsonValue[]
  enums: (Nullable extends true ? (unknown[] | null)[] : unknown[]) | undefined
  defaultValue: (Nullable extends true ? unknown[] | null : unknown[]) | undefined
}

export const toParsedArray = <Nullable extends boolean | undefined>({
  context,
  stackTrail,
  nullable,
  example,
  examples,
  const: constValue,
  enums,
  defaultValue,
  value
}: ToParsedArrayArgs<Nullable>): OasArray<Nullable> => {
  // We only want parse non-items fields here since items is handled below
  const { items, ...rest } = value

  // Parse the object without items field
  if (!v.is(oasArrayDataWithoutItems, rest)) {
    v.parse(oasArrayDataWithoutItems, rest)
  }

  const {
    type: _type,
    title,
    description,
    uniqueItems,
    maxItems,
    minItems,
    readOnly,
    writeOnly,
    deprecated,
    ...skipped
  } = rest

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: value,
    context,
    stackTrail,
    parentType: 'schema:array'
  })

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasArray(
        {
          title: toProse(title),
          description: toProse(description),
          nullable,
          defaultValue: Maybe.fromUndefined(defaultValue),
          items: stackTrail.trace('items', st => {
            // `items` is optional in JSON Schema 2020-12: an array schema
            // without it has unknown items — `{}` falls through toSchemaV3
            // to OasUnknown.
            return context.extractSchema({ value: toSchemaV3({ schema: items ?? {}, stackTrail: st, context }), schema: items ?? {}, stackTrail: st })
          }),
          extensionFields,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          const: Maybe.fromUndefined(constValue),
          uniqueItems,
          maxItems: Maybe.fromUndefined(maxItems),
          minItems: Maybe.fromUndefined(minItems),
          enums: Maybe.fromUndefined(enums),
          readOnly,
          writeOnly,
          deprecated
        },
        context
      )
  )
}

const isArray = (value: unknown): value is unknown[] => {
  return Array.isArray(value)
}
