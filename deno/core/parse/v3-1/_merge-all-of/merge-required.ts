import type { SchemaObject } from './types.ts'

export const containsRequired = (first: SchemaObject, second: SchemaObject): boolean => {
  return Boolean(first.required || second.required)
}

export const mergeRequired = (
  first: SchemaObject,
  second: SchemaObject
): SchemaObject | undefined => {
  if (containsRequired(first, second)) {
    return {
      // A name that both members require is required once: `required` is a set.
      required: [...new Set([...(first.required ?? []), ...(second.required ?? [])])]
    }
  }
}
