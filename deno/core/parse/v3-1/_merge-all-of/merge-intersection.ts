import { decomposeIntersection } from './decompose-intersection.ts'
import type { GetRefFn, NormalizeFn, SchemaOrReference, SchemaObject, MergeSystem } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import { isComposed, splitWrapper, withoutExamples, withoutJoinedExamples, withOwnKeywords } from '@/parse/keptIntersection.ts'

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
  const composed = isComposed(schema)
  const { own, rest } = splitWrapper(schema, system.keptRefs)
  const decomposed = decomposeIntersection({ schema: rest })

  if (decomposed.length === 1 && isEmpty(own)) {
    return decomposed[0]
  }

  const dereffed = decomposed.map(decomposed => {
    return '$ref' in decomposed && !system.keptRefs?.has(decomposed) ? getRef(decomposed) : decomposed
  })

  const result = dereffed.reduce<SchemaOrReference>((acc, decomposed) => {
    const merged = mergeSchemasOrRefs({ first: acc, second: decomposed, getRef, normalize, system: { ...system, composed } })

    return composed ?withoutJoinedExamples({ first: acc, second: decomposed, merged }) : merged
  }, {} as SchemaObject)

  return withOwnKeywords(composed ? withoutExamples(result) : result, own)
}
