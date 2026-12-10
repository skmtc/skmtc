import type { SchemaObject, MergeArgs } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'
export const mergeProperties = ({ first, second, getRef, normalize, system: memberSystem }: MergeArgs<SchemaObject>): SchemaObject | undefined => {
  if (containsProperties(first, second)) {
    const properties = { ...first.properties }
    // A property is not a member of the `allOf`: it keeps its examples, and the later member wins.
    const system = { ...memberSystem, memberExamples: undefined }

    if (!properties) {
      return {
        properties: second.properties
      }
    }

    for (const key in second.properties) {
      if (key in properties) {
        properties[key] = mergeSchemasOrRefs({ first: properties[key], second: second.properties[key], getRef, normalize, system })
      } else {
        properties[key] = second.properties[key]
      }
    }

    return {
      properties
    }
  }
}

const containsProperties = (first: SchemaObject, second: SchemaObject): boolean => {
  return Boolean(first.properties || second.properties)
}
