/**
 * How a merge that follows each `$ref` ends when a schema leads back to
 * itself. Shared by the 3.0, 3.1 and 3.2 parsers.
 *
 * Under `parse.intersections: 'merge'` no `$ref` stays a `$ref` in an
 * `allOf`, so a property that `allOf`s the schema it is in holds itself again
 * once it is merged. There are two places where that can happen:
 *
 * - The parser reads the merged schema and finds the same `allOf` below it.
 *   {@link readOnce} gives that place a ref to the schema that is being read.
 * - The merge itself needs the result it is making, before the parser has a
 *   schema to refer to. {@link mergeOnce} throws a `RecursiveMergeError`.
 *
 * Under `cycles` and `all` the `$ref`s in a cycle stay (`keptRefs.ts`), and
 * neither happens.
 */

import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { SystemSettings } from '@/types/Settings.ts'
import { isRef } from '@/helpers/refFns.ts'
import { toDocumentRefs } from '@/parse/toCyclicRefs.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'

type SchemaOrReference = OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject

/** Whether a merge follows the `$ref`s in a cycle too: every `parse.intersections` but `cycles`, the default, and `all`. */
export const mergesCycles = (system: SystemSettings | undefined): boolean => {
  const setting = system?.intersections ?? 'cycles'

  return setting !== 'cycles' && setting !== 'all'
}

type ReadOnceArgs = {
  schema: SchemaOrReference
  /** The trail of the schema. */
  stackTrail: StackTrail
  context: ParseContextType
  /** Parses the schema. */
  read: () => OasSchema | OasRef<'schema'>
}

const isComposition = (schema: SchemaOrReference): boolean =>
  ['allOf', 'oneOf', 'anyOf'].some(keyword => Array.isArray(Reflect.get(schema, keyword)))

/**
 * Parses a schema, or gives a ref to it when the parser is already inside
 * one with the same content (`ParseContext.readRecursive`). Only an `allOf`,
 * or a union that takes in the keywords beside it, follows a `$ref` as it is
 * parsed, so no other schema is compared.
 */
export const readOnce = ({ schema, stackTrail, context, read }: ReadOnceArgs): OasSchema | OasRef<'schema'> =>
  mergesCycles(context.system) && isComposition(schema) ? context.readRecursive({ schema, stackTrail, read }) : read()

/** What a merge step reads: the mode it merges under, and its one or two schemas. */
export type MergeStep = {
  allOf: 'strict' | 'latestWins'
  schemas: SchemaOrReference[]
}

type MergeOnceArgs = {
  /** The steps that this one is inside, outermost first; `undefined` where no `$ref` in a cycle is followed. */
  steps: MergeStep[] | undefined
  step: MergeStep
  merge: () => SchemaOrReference
}

/**
 * Runs one step of a merge. A step inside a step that reads the same would
 * never end.
 *
 * @throws {RecursiveMergeError} when `step` is one of `steps`
 */
export const mergeOnce = ({ steps, step, merge }: MergeOnceArgs): SchemaOrReference => {
  if (steps === undefined) {
    return merge()
  }

  const start = steps.findIndex(open => isDeepEqual(open, step))

  if (start !== -1) {
    throw new RecursiveMergeError(toFollowed(steps.slice(start)))
  }

  steps.push(step)

  try {
    return merge()
  } finally {
    steps.pop()
  }
}

/** The `$ref`s that the steps of a loop follow. A step can have none left, as each was followed before it: those inside its schemas then lead round. */
const toFollowed = (loop: MergeStep[]): string[] => {
  const schemas = loop.flatMap(step => step.schemas)
  const members = schemas.flatMap((schema): unknown[] => (isRef(schema) ? [schema] : (schema.allOf ?? [])))
  const followed = members.filter(isRef)

  return [...new Set((followed.length > 0 ? followed : toDocumentRefs(schemas)).map(({ $ref }) => $ref))]
}

/**
 * Thrown when a merge needs its own result: a schema and what narrows it
 * lead back to the same two schemas. A generator never meets it: the parser
 * reports it as an `INVALID_SCHEMA` issue at the schema that holds the
 * `allOf`. Test for it with {@link RecursiveMergeError.is}.
 */
export class RecursiveMergeError extends Error {
  constructor(refs: string[]) {
    super(
      `The allOf of ${refs.map(ref => `"${ref}"`).join(' and ')} is recursive: merging it leads back to the same merge, so it never ends. With parse.intersections set to 'cycles', the $ref stays a $ref`
    )
    this.name = 'RecursiveMergeError'
  }

  /** True when `error` is a `RecursiveMergeError`, by its name. */
  static is(error: unknown): error is RecursiveMergeError {
    return error instanceof Error && error.name === 'RecursiveMergeError'
  }
}
