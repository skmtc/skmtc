import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasNumber } from '@/oas/number/Number.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { oasNumberData, numberFormat } from '@/oas/number/number-types.ts'
import { parseNullable } from '../_helpers/parseNullable.ts'
import { parseEnum } from '../_helpers/parseEnum.ts'
import { parseExample } from '../_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { parseConst } from '@/parse/v3-2/_helpers/parseConst.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { parseDefault } from '../_helpers/parseDefault.ts'
import * as v from 'valibot'
import type { StackTrail } from '@/context/StackTrail.ts'
export type ToNumberArgs = {
  value: OpenAPIV3.SchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

export const toNumber = ({ context, value, stackTrail }: ToNumberArgs): OasNumber => {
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
    check: isNumber,
    toMessage: item => `Removed invalid example. Expected "number", got: ${item}`,
    stackTrail
  })

  const { enum: unparsedEnums, ...valueWithoutEnums } = valueWithoutExample

  const enums = parseEnum({
    value: unparsedEnums,
    nullable,
    stackTrail,
    parent: valueWithoutExample,
    context,
    check: isNumber,
    toMessage: item => `Removed invalid enum. Expected "number", got: ${item}`
  })

  // `normalizeSchemaShape` set `enum` to the one value of a `const`, so it is checked as the enum is.
  const constValue = parseConst({ value: unparsedConst, enums, check: isNumber })

  const { default: unparsedDefaultValue, ...valueWithoutDefault } = valueWithoutEnums

  const defaultValue = parseDefault({
    value: unparsedDefaultValue,
    context,
    parent: valueWithoutEnums,
    nullable,
    check: isNumber,
    toMessage: item => `Removed invalid default. Expected "number", got: ${item}`,
    stackTrail
  })

  return toParsedNumber({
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

type ToParsedNumberArgs<Nullable extends boolean | undefined> = {
  value: Omit<OpenAPIV3.SchemaObject, 'nullable' | 'example' | 'enums' | 'default'>
  stackTrail: StackTrail
  context: ParseContextType
  nullable: Nullable
  example: (Nullable extends true ? number | null : number) | undefined
  /** The schema\'s `const`, parsed; left out when it has none. */
  const?: (Nullable extends true ? number | null : number) | undefined
  /** The schema's `examples` entries, parsed; left out when it has none. */
  examples?: JsonValue[]
  enums: (Nullable extends true ? (number | null)[] : number[]) | undefined
  defaultValue: (Nullable extends true ? number | null : number) | undefined
}

const toParsedNumber = <Nullable extends boolean | undefined>({
  context,
  nullable,
  example,
  examples,
  const: constValue,
  enums,
  defaultValue,
  value: valueWithoutEnums,
  stackTrail
}: ToParsedNumberArgs<Nullable>): OasNumber<Nullable> => {
  const { format: unparsedFormat, ...valueWithoutFormat } = valueWithoutEnums

  const format = parseNumberFormat({
    format: unparsedFormat,
    context,
    stackTrail,
    parent: valueWithoutEnums
  })

  if (!v.is(oasNumberData, valueWithoutFormat)) {
    v.parse(oasNumberData, valueWithoutFormat)
  }

  const {
    type: _type,
    title,
    description,
    multipleOf,
    maximum,
    exclusiveMaximum,
    minimum,
    exclusiveMinimum,
    readOnly,
    writeOnly,
    deprecated,
    ...skipped
  } = valueWithoutFormat

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: valueWithoutFormat,
    context,
    stackTrail,
    parentType: 'schema:number'
  })

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasNumber<Nullable>(
        {
          title: toProse(title),
          description: toProse(description),
          nullable,
          default: Maybe.fromUndefined(defaultValue),
          extensionFields,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          const: Maybe.fromUndefined(constValue),
          enums: Maybe.fromUndefined(enums),
          format: Maybe.fromUndefined(format),
          multipleOf: Maybe.fromUndefined(multipleOf),
          maximum: Maybe.fromUndefined(maximum),
          exclusiveMaximum,
          minimum: Maybe.fromUndefined(minimum),
          readOnly,
          writeOnly,
          exclusiveMinimum,
          deprecated
        },
        context
      )
  )
}

type ParseNumberFormatArgs = {
  format: unknown
  context: ParseContextType
  parent: unknown
  stackTrail: StackTrail
}

const parseNumberFormat = ({ format, context, parent, stackTrail }: ParseNumberFormatArgs) => {
  if (format === undefined) {
    return undefined
  }

  if (!v.is(numberFormat, format)) {
    // `format` is an open vocabulary; a value the IR's numberFormat can't
    // hold (e.g. `decimal`) is dropped. Recorded at `debug` — the dropped
    // hint is informational, not a correctness issue.
    context.logIssue({
      key: 'format',
      level: 'debug',
      message: `Invalid format: ${format}`,
      parent,
      stackTrail,
      type: 'INVALID_FORMAT'
    })
    return undefined
  }

  return format
}

const isNumber = (value: unknown): value is number => {
  return typeof value === 'number'
}
