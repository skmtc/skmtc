import type { OpenAPIV3 } from 'openapi-types'
import { isSameSchema } from '@/parse/sameSchema.ts'

/** The keywords for the text of a string, which the 3.0-typed schema object does not have. */
type ContentKeywords = OpenAPIV3.SchemaObject & {
  contentMediaType?: unknown
  contentSchema?: unknown
}

/** Two members that say different things about the text of one string contradict each other. */
export const checkContentConflicts = (first: ContentKeywords, second: ContentKeywords): void => {
  const { contentMediaType: firstType, contentSchema: firstSchema } = first
  const { contentMediaType: secondType, contentSchema: secondSchema } = second

  if (firstType !== undefined && secondType !== undefined && firstType !== secondType) {
    throw new Error(`Cannot merge schemas: conflicting contentMediaType '${firstType}' and '${secondType}'`)
  }

  if (firstSchema !== undefined && secondSchema !== undefined && !isSameSchema(firstSchema, secondSchema)) {
    throw new Error('Cannot merge schemas: conflicting contentSchema')
  }
}
