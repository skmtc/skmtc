import { decomposeUnion, isUnionLevelKey } from './decompose-union.ts'
import type { GetRefFn, NormalizeFn, SchemaOrReference, SchemaObject, MergeSystem } from './types.ts'
import { mergeSchemasOrRefs } from './merge.ts'
import { crossProduct } from './cross-product.ts'
import { isRef } from '@/helpers/refFns.ts'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
type MergeUnionArgs = {
  schema: SchemaObject
  getRef: GetRefFn
  normalize: NormalizeFn
  system: MergeSystem
  groupType: 'oneOf' | 'anyOf'
}

export const mergeUnion = ({
  schema,
  getRef,
  normalize,
  system,
  groupType
}: MergeUnionArgs): SchemaOrReference => {
  const { beforeExcluded, decomposed, afterExcluded } = decomposeUnion({ schema, groupType })

  // if (decomposed.length === 1) {
  //   console.log('DECOMPOSED', JSON.stringify(decomposed[0], null, 2))
  //   const result = {
  //     ...beforeExcluded,
  //     ...decomposed[0],
  //     ...afterExcluded
  //   }

  //   console.log('MERGED UNION - SHORT', JSON.stringify(result, null, 2))

  //   return result
  // }

  const dereffed = decomposed.map(decomposed => {
    return '$ref' in decomposed ? getRef(decomposed) : decomposed
  })

  const result = dereffed.reduce<SchemaObject>((acc, decomposed) => {
    const merged = mergeCrossProduct({
      first: acc,
      second: decomposed,
      getRef,
      normalize,
      system,
      groupType
    })

    return merged
  }, {} as SchemaObject)

  const output = {
    ...beforeExcluded,
    ...result,
    ...afterExcluded
  }

  return output
}

type MergeCrossProductArgs = {
  first: SchemaObject
  second: SchemaObject
  getRef: GetRefFn
  normalize: NormalizeFn
  system: MergeSystem
  groupType: 'oneOf' | 'anyOf'
}

/**
 * The `system` a member's own `allOf` merges under: the `skmtc.config.json`
 * setting, also in the first pass over a cross product's pairs.
 */
export const toOwnSystem = (system: MergeSystem): MergeSystem => ({
  ...system,
  allOf: system.setting ?? system.allOf,
  setting: undefined
})

/** Arguments for {@link mergePairs}. */
type MergePairsArgs = {
  pairs: [SchemaOrReference, SchemaOrReference][]
  /** Merges one pair of the cross product under `pairSystem`. */
  merge: (pair: [SchemaOrReference, SchemaOrReference], pairSystem: MergeSystem) => SchemaOrReference
  system: MergeSystem
}

/**
 * The merge of each pair of the cross product whose members do not
 * contradict. Such a pair is no value of the union, so it is left out, as
 * under `strict`. Only when every pair contradicts does `latestWins` merge
 * them again, the later member winning, without duplicates: Cloudflare's
 * collections say `result` is an object or a string, then an array.
 *
 * The first pass is strict between the two members of a pair only. A
 * member's own `allOf` merges under the `skmtc.config.json` setting
 * ({@link toOwnSystem}). Inside an outer first pass under `latestWins`, a
 * cross product with no pair that merges fails its pair: the outer pass then
 * leaves the pair out, or lets the later member win.
 *
 * A `$ref` that names nothing is not a contradiction, so its pair is not left
 * out for it: the `DanglingRefError` is thrown on, and `parse.danglingRefs`
 * decides (`allOfMember`).
 */
const mergePairs = ({ pairs, merge, system }: MergePairsArgs): SchemaOrReference[] => {
  const mergeEach = (pairSystem: MergeSystem): SchemaOrReference[] =>
    pairs.flatMap(pair => {
      try {
        return [merge(pair, pairSystem)]
      } catch (error) {
        if (DanglingRefError.is(error)) {
          throw error
        }

        return []
      }
    })

  const strict = mergeEach({ ...system, allOf: 'strict', setting: system.setting ?? system.allOf })

  if (strict.length > 0) {
    return strict
  }

  if (system.allOf === 'strict' && system.setting === 'latestWins') {
    throw new Error('No pair of the cross product merges')
  }

  if (system.allOf === 'strict') {
    return strict
  }

  const latest = mergeEach(system).map(item => ({ item, key: JSON.stringify(item) }))

  return latest.filter(({ key }, index) => latest.findIndex(other => other.key === key) === index).map(({ item }) => item)
}

type MergePairArgs = {
  first: SchemaOrReference
  second: SchemaOrReference
  getRef: GetRefFn
  normalize: NormalizeFn
  system: MergeSystem
}

/**
 * The merge of one pair of the cross product. A member that is a `$ref`
 * stays that `$ref` when the merge is equal to its target, as the
 * merge reads it: `type: object`
 * next to a `oneOf` of objects changes no member. The union then refers to
 * the component, and the parser does not make a copy of it under a second
 * key. A member that the merge changes is a new schema, and is returned.
 */
const mergePair = ({ first, second, getRef, normalize, system }: MergePairArgs): SchemaOrReference => {
  // Each target that the merge reads, by its `$ref`. A second read of a
  // `$ref` that names nothing would log its warning again.
  const targets = new Map<string, SchemaObject>()

  const merged = mergeSchemasOrRefs({
    first,
    second,
    getRef: ref => {
      const target = getRef(ref)

      targets.set(ref.$ref, normalize(target))

      return target
    },
    normalize,
    system
  })

  return [first, second].filter(isRef).find(ref => isDeepEqual(merged, targets.get(ref.$ref))) ?? merged
}

export const mergeCrossProduct = ({
  first,
  second,
  getRef,
  normalize,
  system,
  groupType
}: MergeCrossProductArgs): SchemaObject => {
  const firstMembers = Array.isArray(first[groupType]) ? first[groupType] : [first]
  const secondMembers = Array.isArray(second[groupType]) ? second[groupType] : [second]

  // A member that normalizes to `{ nullable: true }`, with at most union-level
  // keys beside it, is a null-only member: it makes the union nullable
  // instead of joining the cross product.
  const firstGroup = firstMembers.filter(member => !isNullableOnly(member, normalize))
  const secondGroup = secondMembers.filter(member => !isNullableOnly(member, normalize))

  const nullable =
    isNullableGroup(first, groupType) ||
    isNullableGroup(second, groupType) ||
    firstGroup.length !== firstMembers.length ||
    secondGroup.length !== secondMembers.length

  const mergedGroup = mergePairs({
    pairs: crossProduct(
      withGroupSiblings({ schema: first, members: firstGroup, getRef, normalize, system, groupType }),
      withGroupSiblings({ schema: second, members: secondGroup, getRef, normalize, system, groupType })
    ),
    merge: ([firstItem, secondItem], pairSystem) => {
      // A kept ref is not read into the merge, so its type is compared here.
      if (pairSystem.allOf === 'strict' && system.keptRefs?.contradict(firstItem, secondItem)) {
        throw new Error('Cannot merge schemas: a member has another type than the reference')
      }

      return mergePair({ first: firstItem, second: secondItem, getRef, normalize, system: pairSystem })
    },
    system
  })

  // A nested group is spread into this one below; its `nullable` carries over.
  const nestedNullable = mergedGroup.some(
    item => !isRef(item) && Array.isArray(item[groupType]) && item.nullable === true
  )

  return {
    [groupType]: mergedGroup.flatMap(item => {
      if (!isRef(item) && Array.isArray(item[groupType])) {
        return item[groupType]
      }

      return [item]
    }),
    ...(nullable || nestedNullable ? { nullable: true } : {})
  }
}

type WithGroupSiblingsArgs = {
  schema: SchemaObject
  members: SchemaOrReference[]
  getRef: GetRefFn
  normalize: NormalizeFn
  system: MergeSystem
  groupType: 'oneOf' | 'anyOf'
}

/**
 * Merge the sibling keys of a `oneOf`/`anyOf` wrapper into each of its
 * `members`. A 3.1 `type: ['string', 'number']` with `minLength` normalizes
 * to a `oneOf` with `minLength` beside it. Union-level keys (`nullable`,
 * `description`, …) are not merged in, and a `$ref` member is returned
 * unchanged. A member that conflicts with the
 * siblings is dropped, as in the cross product, but not one with a `$ref`
 * that names nothing: that is no conflict. A schema with no group is its own
 * only member and is returned unchanged.
 */
const withGroupSiblings = ({
  schema,
  members,
  getRef,
  normalize,
  system,
  groupType
}: WithGroupSiblingsArgs): SchemaOrReference[] => {
  if (!Array.isArray(schema[groupType])) {
    return members
  }

  const siblings: [string, unknown][] = Object.entries(schema).filter(
    ([key]) => key !== groupType && !isUnionLevelKey(key)
  )

  if (siblings.length === 0) {
    return members
  }

  const siblingSchema: SchemaObject = Object.fromEntries(siblings)

  return members
    .map(member => {
      // Merging into a `$ref` member would resolve it and lose its name.
      if (isRef(member)) {
        return member
      }

      try {
        return mergeSchemasOrRefs({ first: siblingSchema, second: member, getRef, normalize, system })
      } catch (error) {
        if (DanglingRefError.is(error)) {
          throw error
        }

        return undefined
      }
    })
    .filter(member => member !== undefined)
}

const isNullableOnly = (member: SchemaOrReference, normalize: NormalizeFn): boolean => {
  if (isRef(member)) {
    return false
  }

  const normalized = collapseNullOnlyUnion(normalize(member), normalize)

  // Union-level keys (`description`, `title`, …) do not change what a
  // null-only member allows.
  return normalized.nullable === true && Object.keys(normalized).every(isUnionLevelKey)
}

/**
 * A `oneOf`/`anyOf` whose every member is null-only (for example
 * `oneOf: [{ type: 'null' }]`) reads as nullable with no other type, not
 * as an empty union: the group is replaced by `nullable: true`. Any other
 * schema is returned unchanged.
 */
export const collapseNullOnlyUnion = (
  schema: SchemaObject,
  normalize: NormalizeFn
): SchemaObject => {
  const isNullOnlyGroup = (members: SchemaOrReference[] | undefined): boolean =>
    Array.isArray(members) &&
    members.length > 0 &&
    members.every(member => isNullableOnly(member, normalize))

  if (isNullOnlyGroup(schema.oneOf)) {
    const { oneOf: _oneOf, ...rest } = schema

    return { ...rest, nullable: true }
  }

  if (isNullOnlyGroup(schema.anyOf)) {
    const { anyOf: _anyOf, ...rest } = schema

    return { ...rest, nullable: true }
  }

  return schema
}

/** Is this a `oneOf`/`anyOf` group wrapper that already carries `nullable`? */
const isNullableGroup = (schema: SchemaObject, groupType: 'oneOf' | 'anyOf'): boolean =>
  Array.isArray(schema[groupType]) && schema.nullable === true
