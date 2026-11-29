import type { StackTrail } from '@/context/StackTrail.ts'
import { toTrailString } from '@/context/documentTrail.ts'
import type { ResultsItem, ResultType } from '@/types/Results.ts'

/**
 * Records one result per stack trail in the `manifest.results` tree, which
 * it builds as results are captured.
 *
 * When several results are captured at the same trail, the most severe one
 * wins (see `resultRankings`).
 *
 * @example
 * ```typescript
 * const resultsLog = new ResultsLog()
 *
 * resultsLog.capture(new StackTrail(['generate', '/pets', 'get']), 'success')
 * resultsLog.capture(new StackTrail(['generate', '/pets/{id}:archive', 'post']), 'error')
 *
 * resultsLog.toTree()
 * // { generate: { '/pets': { get: 'success' }, '/pets/{id}:archive': { post: 'error' } } }
 * ```
 */
export class ResultsLog {
  /** The captured results, nested by their frames as they are captured. */
  #tree: ResultsItem = {}
  /**
   * By trail (`toTrailString`): the result of each trail whose place in the
   * tree a trail captured after it took. That happens only when one trail is
   * a prefix of another. The trail keeps its rank, and its result stays out
   * of the tree.
   */
  #displaced = new Map<string, ResultType>()

  /**
   * Captures `result` at `stackTrail`, unless a more severe result is
   * already recorded there.
   *
   * Frames are used as own-property keys verbatim, so a frame such as
   * `constructor`, `toString` or `0` is a key like any other. A result
   * captured at the empty trail has no key and is left out. A trail's first
   * capture gives its keys their place in the tree, so the keys keep the
   * order the trails were first captured in. When one trail is a prefix of
   * another, the one captured first gives way to the other, as if the
   * trails were written into the tree in the order they were first captured.
   */
  capture(stackTrail: StackTrail, result: ResultType) {
    // `stackTrail` builds a new array on each read, so read it once.
    const frames = stackTrail.stackTrail
    const leafFrame = frames.at(-1)

    if (leafFrame === undefined) {
      return
    }

    const parentFrames = frames.slice(0, -1)
    const livePlace = parentFrames.reduce<ResultsItem | undefined>(toChildNode, this.#tree)
    const current = livePlace !== undefined && Object.hasOwn(livePlace, leafFrame) ? livePlace[leafFrame] : undefined

    if (livePlace !== undefined && typeof current === 'string') {
      if (resultRankings[current] < resultRankings[result]) {
        defineOwn(livePlace, leafFrame, result)
      }

      return
    }

    const key = toTrailString(frames)
    const displaced = this.#displaced.get(key)

    if (displaced !== undefined) {
      if (resultRankings[displaced] < resultRankings[result]) {
        this.#displaced.set(key, result)
      }

      return
    }

    const parent = parentFrames.reduce<ResultsItem>((node, frame, index) => {
      const existing = Object.hasOwn(node, frame) ? node[frame] : undefined
      const existingNode = toNode(existing)

      if (existingNode !== undefined) {
        return existingNode
      }

      // A trail that ends at this frame gives its place to the new trail.
      if (typeof existing === 'string') {
        this.#displaced.set(toTrailString(frames.slice(0, index + 1)), existing)
      }

      const child: ResultsItem = {}
      defineOwn(node, frame, child)

      return child
    }, this.#tree)

    // The trails under this place give it to the new trail.
    const replaced = toNode(Object.hasOwn(parent, leafFrame) ? parent[leafFrame] : undefined)

    if (replaced !== undefined) {
      this.#displaceUnder(replaced, frames)
    }

    defineOwn(parent, leafFrame, result)
  }

  /** The log's own tree of the captured results, one object level per frame. Each later capture changes it. */
  toTree(): ResultsItem {
    return this.#tree
  }

  /** Keeps the result of each trail under `node`, whose frames are `frames`, as displaced. */
  #displaceUnder(node: ResultsItem, frames: readonly string[]): void {
    Object.entries(node).forEach(([frame, value]) => {
      const childFrames = [...frames, frame]
      const childNode = toNode(value)

      if (childNode !== undefined) {
        this.#displaceUnder(childNode, childFrames)
      } else if (typeof value === 'string') {
        this.#displaced.set(toTrailString(childFrames), value)
      }
    })
  }
}

/** `value` when it is a node of the tree, an object that is not an array. */
const toNode = (value: ResultsItem[string] | undefined): ResultsItem | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined

/** The child node of `node` at `frame`, or `undefined` when there is none. */
const toChildNode = (node: ResultsItem | undefined, frame: string): ResultsItem | undefined =>
  node !== undefined && Object.hasOwn(node, frame) ? toNode(node[frame]) : undefined

/** Writes an own, enumerable property, even for keys such as `__proto__`. */
const defineOwn = (node: ResultsItem, key: string, value: ResultsItem | ResultType) => {
  // An assignment to `__proto__` would set the prototype, so that key is defined.
  if (key === '__proto__') {
    Object.defineProperty(node, key, { value, enumerable: true, writable: true, configurable: true })
  } else {
    node[key] = value
  }
}

/**
 * Severity of each result type. A higher number replaces a lower one
 * captured at the same trail.
 */
const resultRankings: Record<ResultType, number> = {
  error: 50,
  warning: 40,
  success: 30,
  skipped: 20,
  notSupported: 10
}
