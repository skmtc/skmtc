import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasBoolean } from '@/oas/boolean/Boolean.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { oasBooleanData } from '@/oas/boolean/boolean-types.ts'
import { parseNullable } from '../_helpers/parseNullable.ts'
import { parseEnum } from '../_helpers/parseEnum.ts'
import { parseExample } from '../_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { parseConst } from '@/parse/v3-2/_helpers/parseConst.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { parseDefault } from '../_helpers/parseDefault.ts'
import * as v from 'valibot'
import type { StackTrail } from '@/context/StackTrail.ts'

export type ToBooleanArgs = {
  value: OpenAPIV3.SchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Transforms an OpenAPI v3 boolean schema object into an internal OAS boolean representation.
 *
 * This function processes OpenAPI boolean schemas by extracting and parsing nullable values,
 * examples, enumerations, and default values. It handles the complete transformation from
 * raw OpenAPI JSON to the SKMTC internal boolean representation with proper validation.
 *
 * The transformation follows a pipeline approach:
 * 1. Parse nullable flag and extract base value
 * 2. Parse example values with nullable support
 * 3. Parse enumeration constraints (typically [true], [false], or [true, false])
 * 4. Parse default values
 * 5. Create final OasBoolean instance
 *
 * @param args - Transformation arguments
 * @param args.value - The OpenAPI v3 boolean schema object to transform
 * @param args.context - Parse context providing utilities and tracing
 * @returns Transformed OAS boolean object with parsed properties
 *
 * @example Basic boolean transformation
 * ```typescript
 * import { toBoolean } from '@skmtc/core';
 *
 * const openApiBoolean = {
 *   type: 'boolean',
 *   default: false
 * };
 *
 * const oasBoolean = toBoolean({
 *   value: openApiBoolean,
 *   context: parseContext
 * });
 *
 * console.log(oasBoolean.default); // false
 * ```
 *
 * @example Boolean with nullable and enum
 * ```typescript
 * const flagBoolean = {
 *   type: 'boolean',
 *   nullable: true,
 *   enum: [true, null],
 *   default: null,
 *   example: true,
 *   title: 'Feature Flag',
 *   description: 'Whether the feature is enabled'
 * };
 *
 * const oasBoolean = toBoolean({
 *   value: flagBoolean,
 *   context: parseContext
 * });
 *
 * console.log(oasBoolean.nullable); // true
 * console.log(oasBoolean.enums); // [true, null]
 * ```
 */
export const toBoolean = ({ value, stackTrail, context }: ToBooleanArgs): OasBoolean => {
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
    check: isBoolean,
    toMessage: item => `Removed invalid example. Expected "boolean", got: ${item}`,
    stackTrail
  })

  const { enum: unparsedEnums, ...valueWithoutEnums } = valueWithoutExample

  const enums = parseEnum({
    value: unparsedEnums,
    nullable,
    parent: valueWithoutExample,
    stackTrail,
    context,
    check: isBoolean,
    toMessage: item => `Removed invalid enum. Expected "boolean", got: ${item}`
  })

  // `normalizeSchemaShape` set `enum` to the one value of a `const`, so it is checked as the enum is.
  const constValue = parseConst({ value: unparsedConst, enums, check: isBoolean })

  const { default: unparsedDefaultValue, ...valueWithoutDefault } = valueWithoutEnums

  const defaultValue = parseDefault({
    value: unparsedDefaultValue,
    context,
    parent: valueWithoutEnums,
    nullable,
    check: isBoolean,
    toMessage: item => `Removed invalid default. Expected "boolean", got: ${item}`,
    stackTrail
  })

  return toParsedBoolean({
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

type ToParsedBooleanArgs<Nullable extends boolean | undefined> = {
  value: Omit<OpenAPIV3.SchemaObject, 'nullable' | 'example' | 'enums'>
  context: ParseContextType
  nullable: Nullable
  example: (Nullable extends true ? boolean | null : boolean) | undefined
  /** The schema\'s `const`, parsed; left out when it has none. */
  const?: (Nullable extends true ? boolean | null : boolean) | undefined
  /** The schema's `examples` entries, parsed; left out when it has none. */
  examples?: JsonValue[]
  enums: (Nullable extends true ? (boolean | null)[] : boolean[]) | undefined
  defaultValue: (Nullable extends true ? boolean | null : boolean) | undefined
  stackTrail: StackTrail
}

export const toParsedBoolean = <Nullable extends boolean | undefined>({
  context,
  nullable,
  example,
  examples,
  const: constValue,
  enums,
  defaultValue,
  value,
  stackTrail
}: ToParsedBooleanArgs<Nullable>): OasBoolean<Nullable> => {
  if (!v.is(oasBooleanData, value)) {
    v.parse(oasBooleanData, value)
  }

  const { type: _type, title, description, readOnly, writeOnly, deprecated, ...skipped } = value

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: value,
    context,
    stackTrail,
    parentType: 'schema:boolean'
  })

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasBoolean(
        {
          nullable,
          title: toProse(title),
          description: toProse(description),
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          const: Maybe.fromUndefined(constValue),
          enums: Maybe.fromUndefined(enums),
          default: Maybe.fromUndefined(defaultValue),
          extensionFields,
          readOnly,
          writeOnly,
          deprecated
        },
        context
      )
  )
}

const isBoolean = (value: unknown): value is boolean => {
  return typeof value === 'boolean'
}
