import { decomposeIntersection } from './decompose-intersection.ts'
import type { GetRefFn, NormalizeFn, SchemaOrReference, SchemaObject, MergeSystem } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { splitOwnKeywords, withOwnKeywords } from '@/parse/keptIntersection.ts'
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

  const dereffed = decomposed.map(decomposed => {
    return '$ref' in decomposed && !system.keptRefs?.has(decomposed) ? getRef(decomposed) : decomposed
  })

  const result = dereffed.reduce<SchemaOrReference>((acc, decomposed) => {
    const merged = mergeSchemasOrRefs({ first: acc, second: decomposed, getRef, normalize, system })

    return merged
  }, {} as SchemaObject)

  return withOwnKeywords(withPlaceNullable(result, rest), own)
}
