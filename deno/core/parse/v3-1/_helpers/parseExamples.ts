import { isJsonValue, type JsonValue } from '@/types/JsonValue.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

/** Arguments for {@link parseExamples}. */
export type ParseExamplesArgs = {
  /** The raw `examples` value of the schema */
  value: unknown
  /** The schema that holds it, used as the issue location's parent */
  parent: unknown
  /** Parse context for logging issues */
  context: ParseContextType
  /** Stack trail for tracking the current parsing location */
  stackTrail: StackTrail
}

/**
 * Parses a schema's `examples` keyword (JSON Schema 2020-12, OpenAPI 3.1 and
 * 3.2): an array of values, an annotation only. Each entry is kept, in
 * document order, without a check against the schema's type.
 *
 * - `undefined` or an empty array → `undefined`
 * - an array of JSON values → the array
 * - anything else → logged as an `INVALID_EXAMPLE` warning and dropped
 *
 * Never throws.
 */
export const parseExamples = ({ value, parent, context, stackTrail }: ParseExamplesArgs): JsonValue[] | undefined => {
  if (value === undefined) {
    return undefined
  }

  if (!Array.isArray(value) || !value.every(isJsonValue)) {
    context.logIssue({
      key: 'examples',
      level: 'warning',
      message: `Removed invalid examples. Expected an array of JSON values, got: ${JSON.stringify(value)}`,
      parent,
      stackTrail,
      type: 'INVALID_EXAMPLE'
    })

    return undefined
  }

  return value.length === 0 ? undefined : value
}
