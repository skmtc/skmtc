import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { ErlangIndented } from '@/src/ErlangIndented.ts'

/**
 * A map, with one association on each line. It is a map type, and a map
 * expression: the two have one form.
 *
 * ```erlang
 * #{
 *     id := binary(),
 *     notes => binary()
 * }
 * ```
 *
 * In a type, `:=` is a key that the map must have, and `=>` is one that it
 * can have: {@link import('@/src/ErlangAssociation.ts').ErlangAssociation}.
 * An absent association (a `Nothing`) is left out. A map with no
 * association is `#{}`.
 */
export class ErlangMap {
  entries: List
  associations: ErlangIndented

  constructor(associations: (Stringable | Maybe<Stringable>)[]) {
    this.entries = new List(associations, ',\n')
    this.associations = new ErlangIndented(this.entries)
  }

  toString(): string {
    return this.entries.isNothing() ? '#{}' : `#{
${this.associations}
}`
  }
}

/** Constructor arguments for {@link ErlangMapUpdate}. */
export type ErlangMapUpdateArgs = {
  /** The map that gets the key: a variable. */
  map: Stringable
  association: Stringable
}

/** A map with one more key: `Map#{id => Value}`. */
export class ErlangMapUpdate {
  map: Stringable
  association: Stringable

  constructor({ map, association }: ErlangMapUpdateArgs) {
    this.map = map
    this.association = association
  }

  toString(): string {
    return `${this.map}#{${this.association}}`
  }
}
