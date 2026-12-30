import { decomposeIntersection } from './decompose-intersection.ts'
import type { GetRefFn, NormalizeFn, SchemaOrReference, SchemaObject, MergeSystem } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { splitOwnKeywords, withOwnKeywords } from '@/parse/keptIntersection.ts'
import { mergeOnce } from '@/parse/recursiveMerge.ts'
import { splitOwnExamples, withPlaceNullable } from '@/parse/mergedExamples.ts'

type MergeIntersectionArgs = {
  schema: SchemaObject
  getRef: GetRefFn
  normalize: NormalizeFn
  system: MergeSystem
  throwOnConflict?: boolean
}

export const mergeIntersection = ({
  schema,
  getRef,
  normalize,
  system
}: MergeIntersectionArgs): SchemaOrReference => {
  // The examples beside the `allOf` are those of the result, so they stay out of the merge.
  // Where a ref stays a ref, the wrapper's other own keywords stay beside the `allOf` too.
  const { own, rest } = system.keptRefs?.holds(schema) ? splitOwnKeywords(schema) : splitOwnExamples(schema)
  const decomposed = decomposeIntersection({ schema: rest })

  if (decomposed.length === 1 && isEmpty(own)) {
    return decomposed[0]
  }

  const result = mergeOnce({
    steps: system.steps,
    step: { allOf: system.allOf, schemas: [schema] },
    merge: () =>
      decomposed
        .map(member => ('$ref' in member && !system.keptRefs?.has(member) ? getRef(member) : member))
        .reduce<SchemaOrReference>(
          (acc, member) => mergeSchemasOrRefs({ first: acc, second: member, getRef, normalize, system }),
          {}
        )
  })

  return withOwnKeywords(withPlaceNullable(result, rest), own)
}
