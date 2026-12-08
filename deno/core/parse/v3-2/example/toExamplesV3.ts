import { nothing } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { toDescriptiveText } from '@/parse/descriptiveFields.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { isRef } from '@/helpers/refFns.ts'
import { toRefV31 } from '../ref/toRefV31.ts'
import { OasExample } from '@/oas/example/Example.ts'
import type { ExampleFields } from '@/oas/example/Example.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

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
  const fields: ExampleFields = { value: example, summary: nothing, description: nothing }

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
  /** Key name for the example context */
  exampleKey: string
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
  exampleKey,
  stackTrail,
  context
}: ToExamplesV3Args): Record<string, OasExample | OasRef<'example'>> | undefined => {
  // An empty map is declared but carries nothing, so it cannot be the richer
  // field — letting it win would discard the singular in favour of no examples
  // at all.
  const namedExamples = examples && Object.keys(examples).length > 0 ? examples : undefined

  // `example` is a literal, so test presence rather than truthiness — `false`,
  // `0` and `''` are all valid example values.
  if (example !== undefined && examples !== undefined) {
    context.logIssue({
      key: 'example',
      level: 'warning',
      message: `Both example and examples are defined for ${exampleKey}; using ${
        namedExamples ? 'examples' : 'example'
      }`,
      parent: examples,
      stackTrail,
      type: 'EXAMPLE_AND_EXAMPLES_DEFINED'
    })
  }

  // The spec makes the two mutually exclusive, so reaching here with both is
  // malformed input. Prefer `examples`: it is the richer field — many entries,
  // each with a summary and description — and the singular carries nothing it
  // cannot express, so this discards strictly less.
  if (namedExamples) {
    return stackTrail.trace('examples', st => {
      const output: Record<string, OasExample | OasRef<'example'>> = {}
      const entries = Object.entries(namedExamples)

      for (const [key, value] of entries) {
        output[key] = st.trace(key, st2 =>
          toExampleV3({ example: value, stackTrail: st2, context })
        )
      }

      return output
    })
  }

  if (example !== undefined) {
    return {
      [exampleKey]: stackTrail.trace('example', st =>
        toExampleSimpleV3({ example, stackTrail: st, context })
      )
    }
  }

  return undefined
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
    value: kept.has('value') ? value : undefined,
    dataValue: kept.has('dataValue') ? dataValue : undefined,
    serializedValue: kept.has('serializedValue') ? serializedValue : undefined,
    externalValue: kept.has('externalValue') ? externalValue : undefined,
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
