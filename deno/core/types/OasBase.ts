/**
 * @fileoverview `OasBase` base class for parsed nodes.
 *
 * Shared base for OAS classes that carry a source-document
 * position, read as a `StackTrail`. The trail is **total**: a parsed
 * node keeps the visitor position; a programmatically-constructed
 * (synthetic) node has the empty trail. Callers convert to a JSON
 * Pointer on demand via `stackTrail.toJsonPointer()`, gating on
 * `stackTrail.isEmpty()` for synthetic nodes — there is no `undefined`.
 *
 * @module OasBase
 */

import type { ParseContextType } from '@/context/parseTypes.ts'
import { StackTrail, type TrailEnd } from '@/context/StackTrail.ts'

/**
 * Key of the node's trail end. A symbol, not a `#private` field, so
 * `assertEquals` and `console.log` see a node's position; it stays out of
 * `Object.keys` and `JSON.stringify`.
 */
const trailEnd: unique symbol = Symbol('trailEnd')

/**
 * Base class for parsed nodes that carry a source-document position.
 *
 * Each schema / operation class extends this so the parse position is
 * declared in one place. Subclass constructors call `super(context)`;
 * `OasBase` reads `context.currentStackTrail` and keeps where it ends,
 * or the empty trail when there is none. Pure parse-time metadata — has
 * no spec semantics.
 *
 * Adds **only** the `stackTrail` accessor. Schema classes remain a
 * discriminated union with literal `type` / `oasType` fields
 * preserved on each subclass.
 */
export class OasBase {
  /**
   * Where the node's trail ends. The frames are shared with every other
   * trail, so a node keeps one reference and no `StackTrail` of its own:
   * a parsed document has one node per schema, and a `StackTrail` each
   * cost about 7 MB on a large document.
   */
  private [trailEnd]: TrailEnd

  constructor(context?: Pick<ParseContextType, 'currentStackTrail'>) {
    // Attribution is always on — keep the position when parsing within
    // an active stack-trail scope; otherwise the node is synthetic and
    // has the empty (positionless) trail.
    this[trailEnd] =
      context?.currentStackTrail === undefined ? undefined : context.currentStackTrail.toEnd()
  }

  /**
   * The node's position, as a new `StackTrail` on each read: changing it
   * does not move the node. The empty trail when the node was constructed
   * programmatically (no parse context / no active stack-trail scope) — a
   * synthetic node with no source position. No parsed node is ever at the
   * empty trail, so `isEmpty()` cleanly means "synthetic".
   */
  get stackTrail(): StackTrail {
    return StackTrail.fromEnd(this[trailEnd])
  }

  /** Moves the node to the position of `trail`. A later change to `trail` does not move it. */
  set stackTrail(trail: StackTrail) {
    this[trailEnd] = trail.toEnd()
  }
}
