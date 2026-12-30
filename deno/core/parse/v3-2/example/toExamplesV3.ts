import { Maybe, nothing } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import { hasUsableExample } from '@/parse/hasUsableExample.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { isRef } from '@/helpers/refFns.ts'
import { toRefV31 } from '../ref/toRefV31.ts'
import { OasExample, SINGULAR_EXAMPLE_KEY } from '@/oas/example/Example.ts'
import type { ExampleFields } from '@/oas/example/Example.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { setOwn } from '@/helpers/ownKeys.ts'

/** A 3.2 Example Object: the 3.0 shape plus `dataValue` and `serializedValue`. */
export type ExampleObjectV32 = OpenAPIV3.ExampleObject & {
  dataValue?: unknown
  serializedValue?: string
}

export type ToExampleSimpleV3Args = {
  /**
   * The example value itself. The singular `example` field of a media type,
   * parameter or header is a LITERAL value — not an Example Object — so it
   * carries no `summary`, `description` or `externalValue` to read.
   */
  example: unknown
  /** The stack trail for tracing */
  stackTrail: StackTrail
  /** Parse context for tracing and error handling */
  context: ParseContextType
}

/**
 * Creates a simple OAS example from a value.
 *
 * Wraps a literal example value as an {@link OasExample}. Used for the singular
 * `example` field, where only the value exists.
 *
 * @param args - Arguments containing the example value
 * @returns OasExample object with the provided value
 */
export const toExampleSimpleV3 = ({
  example
}: ToExampleSimpleV3Args): OasExample | OasRef<'example'> => {
  const fields: ExampleFields = {
    value: Maybe.fromUndefined(example),
    dataValue: nothing,
    serializedValue: nothing,
    externalValue: nothing,
    summary: nothing,
    description: nothing
  }

  return new OasExample(fields)
}

/**
 * Arguments for processing OpenAPI v3 examples into OAS example objects.
 *
 * Handles both single example and examples collection scenarios,
 * with context for tracing and error handling.
 */
export type ToExamplesV3Args = {
  /** The singular `example` field — a literal value, not an Example Object */
  example: unknown
  /** Collection of named examples (OpenAPI v3 format) */
  examples: Record<string, ExampleObjectV32 | OpenAPIV3.ReferenceObject> | undefined
  /** The media type, parameter or header that has the examples, as a warning names it */
  holderName: string
  /** The stack trail for tracing */
  stackTrail: StackTrail
  /** Parse context for tracing and error handling */
  context: ParseContextType
}

/**
 * Processes OpenAPI v3 examples into OAS example objects.
 *
 * Handles both single example and examples collection scenarios,
 * converting them to the internal OAS representation. Provides
 * warnings when both formats are specified simultaneously.
 *
 * @param args - Arguments containing example data and context
 * @returns Record of processed examples, or undefined if no examples
 */
export const toExamplesV3 = ({
  example,
  examples,
  holderName,
  stackTrail,
  context
}: ToExamplesV3Args): Record<string, OasExample | OasRef<'example'>> | undefined => {
  // The spec makes the two mutually exclusive, so both is malformed input.
  // Prefer `examples`, the richer field, unless no entry of it has a value.
  // A `serializedValue` alone does not count. `example` is a literal, so test
  // presence rather than truthiness: `false`, `0` and `''` are all valid
  // example values.
  const keepsExample =
    example !== undefined &&
    !hasUsableExample({ examples, valueFields: ['value', 'externalValue', 'dataValue'] })

  if (example !== undefined && examples !== undefined) {
    context.logIssue({
      key: 'example',
      level: 'warning',
      message: `Both example and examples are defined for ${holderName}; using ${
        keepsExample ? 'example' : 'examples'
      }`,
      parent: examples,
      stackTrail,
      type: 'EXAMPLE_AND_EXAMPLES_DEFINED'
    })
  }

  if (keepsExample) {
    return {
      [SINGULAR_EXAMPLE_KEY]: stackTrail.trace('example', st =>
        toExampleSimpleV3({ example, stackTrail: st, context })
      )
    }
  }

  return toNamedExamplesV3({ examples, stackTrail, context })
}

export type ToNamedExamplesV3Args = Pick<ToExamplesV3Args, 'examples' | 'stackTrail' | 'context'>

/**
 * Parses a map of named examples. Each entry keeps its key. An absent or empty
 * map gives `undefined`.
 */
export const toNamedExamplesV3 = ({
  examples,
  stackTrail,
  context
}: ToNamedExamplesV3Args): Record<string, OasExample | OasRef<'example'>> | undefined => {
  if (!examples || Object.keys(examples).length === 0) {
    return undefined
  }

  return stackTrail.trace('examples', st => {
    const output: Record<string, OasExample | OasRef<'example'>> = {}

    for (const [key, value] of Object.entries(examples)) {
      const parsed = st.trace(key, st2 => toExampleV3({ example: value, stackTrail: st2, context }))
      setOwn(output, key, parsed)
    }

    return output
  })
}

export type ToExampleV3Args = {
  example: ExampleObjectV32 | OpenAPIV3.ReferenceObject
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Processes a single OpenAPI v3 example into an OAS example object.
 *
 * Converts OpenAPI v3 example objects or references into the internal
 * OAS representation, handling both direct examples and $ref references.
 * Processes specification extensions and maintains all example metadata.
 *
 * @param args - Arguments containing the example and parsing context
 * @returns OasExample object or reference to an example
 */
export const toExampleV3 = ({
  example,
  stackTrail,
  context
}: ToExampleV3Args): OasExample | OasRef<'example'> => {
  if (isRef(example)) {
    return toRefV31({ ref: example, refType: 'example', stackTrail, context })
  }

  // `externalValue` is the alternative to `value` — an example too large or too
  // awkward to inline. Leaving it in `skipped` both loses it and reports a
  // standard field as an unexpected property.
  const { summary, description, value, dataValue, serializedValue, externalValue, ...skipped } =
    example

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: example,
    context,
    stackTrail,
    parentType: 'example'
  })

  const kept = toKeptValueFields({
    present: { dataValue, value, serializedValue, externalValue },
    example,
    stackTrail,
    context
  })

  return new OasExample({
    summary: toProse(toDescriptiveText({ key: 'summary', value: summary, stackTrail, context })),
    description: toProse(toDescriptiveText({ key: 'description', value: description, stackTrail, context })),
    value: kept.has('value') ? Maybe.fromUndefined(value) : nothing,
    dataValue: kept.has('dataValue') ? Maybe.fromUndefined(dataValue) : nothing,
    serializedValue: kept.has('serializedValue') ? Maybe.fromUndefined(serializedValue) : nothing,
    externalValue: kept.has('externalValue') ? Maybe.fromUndefined(externalValue) : nothing,
    extensionFields
  })
}

type ValueField = 'dataValue' | 'value' | 'serializedValue' | 'externalValue'

/** The value fields in the order they are kept when two conflict. */
const valueFieldPrecedence: ValueField[] = [
  'dataValue',
  'value',
  'serializedValue',
  'externalValue'
]

/** The fields the 3.2 spec forbids next to each value field. */
const valueFieldExclusions: Record<ValueField, ValueField[]> = {
  dataValue: ['value'],
  value: ['dataValue', 'serializedValue', 'externalValue'],
  serializedValue: ['value', 'externalValue'],
  externalValue: ['value', 'serializedValue']
}

type ToKeptValueFieldsArgs = {
  present: Record<ValueField, unknown>
  example: ExampleObjectV32
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Picks the value fields to keep. A field that conflicts with one already
 * kept is logged as `INVALID_EXAMPLE` and dropped.
 */
const toKeptValueFields = ({
  present,
  example,
  stackTrail,
  context
}: ToKeptValueFieldsArgs): Set<ValueField> => {
  return valueFieldPrecedence
    .filter(field => present[field] !== undefined)
    .reduce((kept, field) => {
      const conflict = valueFieldExclusions[field].find(other => kept.has(other))

      if (conflict === undefined) {
        return new Set([...kept, field])
      }

      context.logIssue({
        key: field,
        level: 'warning',
        message: `Example has both '${conflict}' and '${field}', which are mutually exclusive; keeping '${conflict}'`,
        parent: example,
        stackTrail,
        type: 'INVALID_EXAMPLE'
      })

      return kept
    }, new Set<ValueField>())
}
