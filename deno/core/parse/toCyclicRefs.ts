import { isPlainObject } from '@/parse/isPlainObject.ts'
import {
  isRef,
  toRawRefTarget,
  toRefParts,
  toRefPathBucket,
  toRefPointer,
  toSchemaComponentRef,
  isRemoteRefPath,
  type RefParts
} from '@/helpers/refFns.ts'
import type { RefName } from '@/types/RefName.ts'
import { escapeSegment, unescapeSegment } from '@/types/JsonPointer.ts'

/** Keywords whose value is data, so a `$ref` inside it is not a reference. */
export const DATA_KEYWORDS = ['default', 'example', 'examples', 'enum', 'const']

/** Keywords whose value is a map of names to schemas: a name in it is not a keyword. */
export const SCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']

/** A `$ref` object as a raw document has it. */
export type RawRef = { $ref: string }

/** The pointer of a `$ref` inside a schema, and the key of the schema it points at. */
type GraphEdge = { pointer: string; target: string }

/** A `$ref` object and its pointer in the document. */
type PlacedRef = { ref: RawRef; pointer: string }

/** The pointer of the value under `key` of the value at `pointer`. */
const toChildPointer = (pointer: string, key: string | number): string => `${pointer}/${escapeSegment(String(key))}`

/**
 * Runs `walk` inside `value` unless `value` is one of `ancestors`, the
 * objects on the way down to it. A document parsed from YAML can hold an
 * object inside itself (a recursive anchor): the walk stops there. An object
 * shared by two places is not an ancestor of the second, so it is walked at
 * each of its pointers.
 */
export const withinAncestors = (ancestors: Set<object>, value: object, walk: () => void): void => {
  if (ancestors.has(value)) {
    return
  }

  ancestors.add(value)

  try {
    walk()
  } finally {
    ancestors.delete(value)
  }
}

/** Adds the refs inside `child`, the value under `key` of the value at `pointer`. A value that is not an object holds none, so its pointer is not built. */
const addChildRefs = (
  child: unknown,
  pointer: string,
  key: string | number,
  found: PlacedRef[],
  ancestors: Set<object>
): void => {
  if (typeof child === 'object' && child !== null) {
    toSchemaRefs(child, toChildPointer(pointer, key), found, ancestors)
  }
}

/** Every `$ref` object anywhere inside a raw schema at `pointer`, with its pointer, added to `found` in document order. */
const toSchemaRefs = (
  value: unknown,
  pointer: string,
  found: PlacedRef[] = [],
  ancestors: Set<object> = new Set()
): PlacedRef[] => {
  if (Array.isArray(value)) {
    withinAncestors(ancestors, value, () =>
      value.forEach((item, index) => addChildRefs(item, pointer, index, found, ancestors))
    )

    return found
  }

  if (!isPlainObject(value)) {
    return found
  }

  withinAncestors(ancestors, value, () => {
    if (isRef(value)) {
      found.push({ ref: value, pointer })
    }

    Object.entries(value).forEach(([key, child]) => {
      if (DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
        return
      }

      if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
        const mapPointer = toChildPointer(pointer, key)

        withinAncestors(ancestors, child, () =>
          Object.entries(child).forEach(([name, member]) => addChildRefs(member, mapPointer, name, found, ancestors))
        )
      } else {
        addChildRefs(child, pointer, key, found, ancestors)
      }
    })
  })

  return found
}

/**
 * Adds to `found` the `$ref` of every `$ref` object anywhere inside a raw
 * schema. It reads the schema as {@link toSchemaRefs} does, and builds no
 * pointers, for a caller that reads each schema of a large document.
 */
export const addSchemaRefTargets = (value: unknown, found: Set<string>, ancestors: Set<object> = new Set()): void => {
  if (Array.isArray(value)) {
    withinAncestors(ancestors, value, () => value.forEach(item => addSchemaRefTargets(item, found, ancestors)))

    return
  }

  if (!isPlainObject(value)) {
    return
  }

  withinAncestors(ancestors, value, () => {
    if (isRef(value)) {
      found.add(value.$ref)
    }

    Object.entries(value).forEach(([key, child]) => {
      if (typeof child !== 'object' || child === null || DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
        return
      }

      if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
        withinAncestors(ancestors, child, () =>
          Object.values(child).forEach(member => addSchemaRefTargets(member, found, ancestors))
        )
      } else {
        addSchemaRefTargets(child, found, ancestors)
      }
    })
  })
}

/** Every `$ref` object anywhere in a raw document, added to `found` in document order. */
export const toDocumentRefs = (value: unknown, found: RawRef[] = [], ancestors: Set<object> = new Set()): RawRef[] => {
  if (Array.isArray(value)) {
    withinAncestors(ancestors, value, () => value.forEach(item => toDocumentRefs(item, found, ancestors)))

    return found
  }

  if (!isPlainObject(value)) {
    return found
  }

  withinAncestors(ancestors, value, () => {
    if (isRef(value)) {
      found.push(value)
    }

    Object.values(value).forEach(child => toDocumentRefs(child, found, ancestors))
  })

  return found
}

/** Whether a ref can point at a schema: not a remote one, and not one to another kind of component. */
export const canNameSchema = ({ refName, refPath }: RefParts): boolean => {
  const bucket = toRefPathBucket(refPath)

  return refName !== '' && !isRemoteRefPath(refPath) && (bucket === undefined || bucket === 'schemas')
}

/** The document's schema ref graph: each schema component and each other ref target, by `toRefPointer`, with the refs inside it. */
const toRefGraph = (document: unknown, refs: readonly RawRef[]): Map<string, GraphEdge[]> => {
  const components = isPlainObject(document) ? document.components : undefined
  const schemas = isPlainObject(components) ? components.schemas : undefined
  const names = isPlainObject(schemas) ? Object.keys(schemas) : []

  const graph = new Map<string, GraphEdge[]>()
  const pending: RefParts[] = [
    ...names.map(name => toSchemaComponentRef(name as RefName)),
    ...refs.map(({ $ref }) => toRefParts({ $ref }))
  ]

  // `pending` grows while it is walked: each target may hold refs to more targets.
  for (const parts of pending) {
    const key = toRefPointer(parts)

    if (graph.has(key) || !canNameSchema(parts)) {
      continue
    }

    const edges = toSchemaRefs(toRawRefTarget(document, parts), key).map(({ ref, pointer }) => ({
      pointer,
      parts: toRefParts({ $ref: ref.$ref })
    }))

    graph.set(key, edges.map(edge => ({ pointer: edge.pointer, target: toRefPointer(edge.parts) })))
    edges.forEach(edge => pending.push(edge.parts))
  }

  return graph
}

type Visit = { index: number; low: number }
type Frame = { node: string; edges: GraphEdge[]; next: number }

/**
 * The strongly connected set of each node, as a number (Tarjan). Iterative, so
 * a long chain of refs does not run out of stack.
 */
const toConnectedSets = (graph: Map<string, GraphEdge[]>): Map<string, number> => {
  const visits = new Map<string, Visit>()
  const open: string[] = []
  const sets = new Map<string, number>()

  const enter = (node: string): Frame => {
    visits.set(node, { index: visits.size, low: visits.size })
    open.push(node)

    return { node, edges: graph.get(node) ?? [], next: 0 }
  }

  for (const root of graph.keys()) {
    if (visits.has(root)) {
      continue
    }

    const frames = [enter(root)]

    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const visit = visits.get(frame.node)
      const edge = frame.edges[frame.next]

      if (visit === undefined) {
        break
      }

      if (edge !== undefined) {
        frame.next += 1
        const seen = visits.get(edge.target)

        if (seen === undefined) {
          frames.push(enter(edge.target))
        } else if (!sets.has(edge.target)) {
          visit.low = Math.min(visit.low, seen.index)
        }

        continue
      }

      frames.pop()
      const caller = frames.at(-1)
      const parent = caller && visits.get(caller.node)

      if (parent) {
        parent.low = Math.min(parent.low, visit.low)
      }

      if (visit.low === visit.index) {
        const id = visit.index

        open.splice(open.lastIndexOf(frame.node)).forEach(node => sets.set(node, id))
      }
    }
  }

  return sets
}

/** Where the `$ref`s in a cycle are written in a document. */
export type CyclicRefPlaces = {
  /** The pointer of each `$ref` in a cycle. */
  refs: Set<string>
  /** For each pointer above a `$ref` in a cycle, the keys, as escaped segments, that lead down to one. */
  steps: Map<string, Set<string>>
}

/** Adds each pointer above `pointer`, and the key that leads down from it, to `steps`. */
const addSteps = (steps: Map<string, Set<string>>, pointer: string): void => {
  const end = pointer.lastIndexOf('/')

  if (end <= 0) {
    return
  }

  const parent = pointer.slice(0, end)
  const keys = steps.get(parent)

  if (keys === undefined) {
    steps.set(parent, new Set([pointer.slice(end + 1)]))
    addSteps(steps, parent)
  } else {
    keys.add(pointer.slice(end + 1))
  }
}

/**
 * Where the `$ref`s of a raw document that are in a cycle are written: the
 * ref's target leads back, through any refs, to a schema that holds the ref.
 * A ref inside a deep ref target is held by that target and by the schema
 * around it.
 *
 * The answer is pointers, so it holds for any read of the document, and it
 * depends on the document only, not on where a parse enters it.
 *
 * `documentRefs` is {@link toDocumentRefs} of the document, for a caller that has it.
 */
export const toCyclicRefPlaces = (
  document: unknown,
  documentRefs: readonly RawRef[] = toDocumentRefs(document)
): CyclicRefPlaces => {
  const graph = toRefGraph(document, documentRefs)
  const sets = toConnectedSets(graph)
  const refs = new Set(
    [...graph].flatMap(([holder, edges]) =>
      edges.filter(({ target }) => sets.get(target) === sets.get(holder)).map(({ pointer }) => pointer)
    )
  )
  const steps = new Map<string, Set<string>>()

  refs.forEach(pointer => addSteps(steps, pointer))

  return { refs, steps }
}

/** The child of `value` under the escaped segment `segment`: objects by key and arrays by index, as `toRawRefTarget` reads them. */
const toChild = (value: object, segment: string): unknown => {
  const key = unescapeSegment(segment)

  if (Array.isArray(value)) {
    return /^\d+$/.test(key) ? value[Number(key)] : undefined
  }

  return isPlainObject(value) && Object.hasOwn(value, key) ? value[key] : undefined
}

/**
 * Adds to `marked` each `$ref` object in `value`, the value at `pointer`, that
 * is in a cycle. It reads only the keys on the way to one.
 */
export const markCyclicRefs = (places: CyclicRefPlaces, marked: WeakSet<object>, pointer: string, value: unknown): void => {
  if (typeof value !== 'object' || value === null) {
    return
  }

  if (places.refs.has(pointer) && isRef(value)) {
    marked.add(value)
  }

  places.steps.get(pointer)?.forEach(segment => markCyclicRefs(places, marked, `${pointer}/${segment}`, toChild(value, segment)))
}

/** The `$ref` objects of a raw document that are in a cycle, in the objects one read of the document gives. */
export const toCyclicRefs = (document: unknown): WeakSet<object> => {
  const marked = new WeakSet<object>()

  markCyclicRefs(toCyclicRefPlaces(document), marked, '#', document)

  return marked
}
