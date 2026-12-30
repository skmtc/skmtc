import type { OpenAPIV3 } from 'openapi-types'
import type { MergeArgs, SchemaObject, SchemaOrReference } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'

/** A schema with the keywords for the text of a string, which the 3.0-typed schema object does not have. */
type WithContent = OpenAPIV3.SchemaObject & {
  contentMediaType?: unknown
  contentSchema?: SchemaOrReference
}

/** What {@link mergeContentSchema} adds to a merged schema. */
type MergedContent = {
  contentSchema?: SchemaOrReference
}

/** One string cannot be two kinds of text. */
export const checkContentMediaTypeConflicts = (first: WithContent, second: WithContent): void => {
  const { contentMediaType: firstType } = first
  const { contentMediaType: secondType } = second

  if (firstType !== undefined && secondType !== undefined && firstType !== secondType) {
    throw new Error(`Cannot merge schemas: conflicting contentMediaType '${firstType}' and '${secondType}'`)
  }
}

/** Two members that both describe the value in the text describe one value, so their schemas merge, as `items` do. */
export const mergeContentSchema = ({ first, second, getRef, normalize, system }: MergeArgs<SchemaObject>): MergedContent => {
  const { contentSchema: firstContent }: WithContent = first
  const { contentSchema: secondContent }: WithContent = second

  // A boolean schema is not merged: the string parser reports it.
  return typeof firstContent === 'object' && typeof secondContent === 'object'
    ? { contentSchema: mergeSchemasOrRefs({ first: firstContent, second: secondContent, getRef, normalize, system }) }
    : {}
}
