import { Maybe } from '@/dsl/Nothing.ts'
import { toSchemaRef } from '@/test/toSchemaRef.ts'
import type { ParseContextType, LogSkippedValuesArgs } from '../context/parseTypes.ts'
import type { SkmtcParsedDocument } from '../types/SkmtcDocument.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema, OasFlatSchema } from '@/oas/schema/Schema.ts'

/**
 * `extractSchema` of a mock context. A scalar, an array and a ref stay at
 * the position, as in `ParseContext`. A mock context has no components, so
 * a schema that `ParseContext` makes a component is an error here: parse it
 * with `toParseContext`.
 */
export const leaveAtPosition = ({ value }: { value: OasSchema | OasRef<'schema'> }): OasFlatSchema | OasRef<'schema'> => {
  if (value.isRef()) {
    return value
  }

  switch (value.type) {
    case 'object':
    case 'union':
    case 'intersection':
      throw new Error(`A mock context cannot make a schema of type '${value.type}' a component`)
    default:
      return value
  }
}

/**
 * `toStringFormat` of a mock context. A mock context has no document, so a
 * string has no position: its format is as written.
 */
export const keepFormat = ({ format }: { format: string | undefined }): Maybe<string> => Maybe.fromUndefined(format)

/**
 * Mock implementation of ParseContext for testing purposes.
 *
 * Provides simplified implementations of ParseContext methods that
 * can be used in unit tests without requiring a full parse context
 * setup. Methods perform minimal operations to enable testing of
 * parsing logic without side effects.
 *
 * @example Usage in tests
 * ```typescript
 * import { mockParseContext } from '@skmtc/core/test';
 *
 * const result = someParsingFunction({
 *   context: mockParseContext,
 *   value: testValue
 * });
 *
 * // Test the result without worrying about logging or tracing
 * expect(result).toEqual(expectedValue);
 * ```
 */
export const mockParseContext = {
  trace<T>(_token: string | string[], fn: () => T): T {
    return fn()
  },

  logSkippedFields({
    skipped,
    parent: _parent,
    parentType: _parentType
  }: LogSkippedValuesArgs): void {
    Object.entries(skipped).forEach(([_key, _value]) => {
      // console.log(`Skipped field: ${key}, value: ${value}`)
    })
  },

  logIssue(): void {
    //do nothing
  },

  extractSchema: leaveAtPosition,

  // A mock context has no components. The schema of a media type gets a ref
  // into a document of its own, which has only that schema.
  extractMediaTypeSchema({ value }: { value: OasSchema | OasRef<'schema'> }): OasRef<'schema'> {
    return value.isRef() ? value : toSchemaRef(value)
  },

  toStringFormat: keepFormat,

  logIssueNoKey(): void {
    //do nothing
  },

  stackTrail: {
    append: () => {},
    remove: () => {},
    clone: () => ({ append: () => {}, remove: () => {}, clone: () => ({}) })
  },

  // gen-maps surface: no current stackTrail, so capture no-ops.
  // withStackTrail is a passthrough so factories don't blow up.
  currentStackTrail: undefined,
  withStackTrail<T>(_stackTrail: unknown, fn: () => T): T {
    return fn()
  }
} as unknown as ParseContextType

/**
 * Build a minimal `ParseContextType` stub wrapping a parsed document.
 * Used by tests that need to construct an `OasRef` (whose constructor
 * derives `document` from `context.parsedDocument`) without spinning
 * up a full ParseContext.
 */
export const toRefParseContextStub = (parsedDocument: SkmtcParsedDocument): ParseContextType =>
  ({
    parsedDocument,
    currentStackTrail: undefined
  }) as unknown as ParseContextType
