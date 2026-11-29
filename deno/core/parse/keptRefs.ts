import type { OpenAPIV3 } from 'openapi-types'
import { isRef, toGetRef } from '@/helpers/refFns.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toCyclicRefPlaces, type CyclicRefPlaces } from '@/parse/toCyclicRefs.ts'
import { haveNoCommonType, toDeclaredTypes } from '@/parse/toDeclaredTypes.ts'
import { unescapeSegment } from '@/types/JsonPointer.ts'

type SchemaObject = OpenAPIV3.SchemaObject
type ReferenceObject = OpenAPIV3.ReferenceObject
type SchemaOrReference = SchemaObject | ReferenceObject

/** The refs that `parse.intersections` keeps out of a merge. */
export type KeptRefs = {
  /** Whether a merge keeps this `$ref` object as a ref. */
  has: (ref: ReferenceObject) => boolean
  /** Returns `to`, a `$ref` object made from `from`, kept when `from` is. */
  copy: (from: ReferenceObject, to: ReferenceObject) => ReferenceObject
  /** Whether merging this schema gives an intersection: it is a kept ref or has one in its `allOf`, also through refs that are not kept. */
  holds: (schema: SchemaOrReference) => boolean
  /** Whether a pair that holds a kept ref allows no value: the two types, read through refs, have none in common. */
  contradict: (first: SchemaOrReference, second: SchemaOrReference) => boolean
  /** Marks the kept refs in `value`, which core read from the document at `pointer`. */
  take: (pointer: string, value: unknown) => void
}

type ToKeptRefsArgs = {
  /** The document as the host gave it, where the refs in a cycle are found by pointer. */
  input: OpenAPIV3.Document
  /** The document the parse reads, which marks each entry it gives (`toTakingDocument`). */
  documentObject: OpenAPIV3.Document
  /** `skmtc.config.json` `parse.intersections`. */
  setting: 'merge' | 'cycles' | 'all' | undefined
}

/** The child of `value` under the escaped segment `segment`. */
const toChild = (value: object, segment: string): unknown => {
  const key = unescapeSegment(segment)

  if (Array.isArray(value)) {
    return /^\d+$/.test(key) ? value[Number(key)] : undefined
  }

  return isPlainObject(value) && Object.hasOwn(value, key) ? value[key] : undefined
}

/** Adds to `marked` each `$ref` object in `value`, at `pointer`, that `places` names. */
const mark = (places: CyclicRefPlaces, marked: WeakSet<object>, pointer: string, value: unknown): void => {
  if (typeof value !== 'object' || value === null) {
    return
  }

  if (places.refs.has(pointer) && isRef(value)) {
    marked.add(value)
  }

  places.steps.get(pointer)?.forEach(segment => mark(places, marked, `${pointer}/${segment}`, toChild(value, segment)))
}

/**
 * The refs a merge of this document keeps, or `undefined` under `merge`.
 *
 * Under `cycles` a ref is kept by where it is written: core marks the refs in
 * a cycle in each entry it reads from the document, so a document that gives
 * a new copy of an entry on each read keeps the same refs as parsed JSON. The
 * places are found once, at the first question a merge asks.
 */
export const toKeptRefs = ({ input, documentObject, setting = 'cycles' }: ToKeptRefsArgs): KeptRefs | undefined => {
  if (setting === 'merge') {
    return undefined
  }

  const marked = new WeakSet<object>()
  const found: { places?: CyclicRefPlaces; taken: { pointer: string; value: WeakRef<object> }[] } = { taken: [] }

  // An entry read before the places are found is marked when they are. A
  // weak reference keeps no entry that core has let go.
  const toMarked = (): WeakSet<object> => {
    if (found.places === undefined) {
      const places = toCyclicRefPlaces(input)

      found.places = places
      found.taken.forEach(({ pointer, value }) => mark(places, marked, pointer, value.deref()))
      found.taken = []
    }

    return marked
  }

  const take = (pointer: string, value: unknown): void => {
    if (setting !== 'cycles' || typeof value !== 'object' || value === null) {
      return
    }

    if (found.places === undefined) {
      found.taken.push({ pointer, value: new WeakRef(value) })
    } else {
      mark(found.places, marked, pointer, value)
    }
  }

  const has = (ref: ReferenceObject): boolean => setting === 'all' || toMarked().has(ref)
  const getRef = toGetRef(documentObject)

  // A ref that names nothing is reported where the merge follows it.
  const peek = (ref: ReferenceObject): SchemaObject | undefined => {
    try {
      return getRef(ref)
    } catch (error) {
      if (DanglingRefError.is(error)) {
        return undefined
      }

      throw error
    }
  }

  const held = new WeakMap<object, boolean>()

  const isHolder = (schema: SchemaOrReference): boolean => {
    if (isRef(schema)) {
      const target = has(schema) ? undefined : peek(schema)

      return has(schema) || (target !== undefined && holds(target))
    }

    return Array.isArray(schema.allOf) && schema.allOf.some(holds)
  }

  const holds = (schema: SchemaOrReference): boolean => {
    // A document in the wild may hold a string where a member belongs.
    if (!isPlainObject(schema)) {
      return false
    }

    const known = held.get(schema)

    if (known !== undefined) {
      return known
    }

    const result = isHolder(schema)
    held.set(schema, result)

    return result
  }

  return {
    has,
    holds,
    take,
    copy: (from, to) => {
      if (setting === 'cycles' && toMarked().has(from)) {
        marked.add(to)
      }

      return to
    },
    contradict: (first, second) =>
      (holds(first) || holds(second)) &&
      haveNoCommonType(toDeclaredTypes({ schema: first, peek }), toDeclaredTypes({ schema: second, peek }))
  }
}
