import type { Stringable } from '@skmtc/core'

/** An item of a {@link PyList}. `undefined` and `null` are absent items. */
export type PyListItem<Item extends Stringable> = Item | undefined | null

/** Constructor options for {@link PyList}. */
export type PyListOptions = {
  /** The text between two items. */
  separator: string
}

/**
 * A list of items of one kind, joined when the file renders.
 *
 * Build it in a constructor from the producers of the items. It keeps the
 * producers, so their imports and their attribution stay with them: an
 * `items.map(…).join(…)` in a constructor would render them too early.
 *
 * An item that is `undefined` or `null` is absent and is left out. `0`,
 * `false` and `''` are values and stay.
 *
 * @example
 * ```typescript
 * this.members = PyList.toUnion(schema.members.map(member => toValue(member)))
 * // renders: Cat | Dog
 * ```
 */
export class PyList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: PyListItem<Item>[], { separator }: PyListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** Items of a call, a parameter list, a subscript or a tuple: `a, b`. */
  static toArguments<Item extends Stringable>(items: PyListItem<Item>[]): PyList<Item> {
    return new PyList(items, { separator: ', ' })
  }

  /** Statements, one on each line. */
  static toLines<Item extends Stringable>(items: PyListItem<Item>[]): PyList<Item> {
    return new PyList(items, { separator: '\n' })
  }

  /** The members of a union type: `A | B`. */
  static toUnion<Item extends Stringable>(items: PyListItem<Item>[]): PyList<Item> {
    return new PyList(items, { separator: ' | ' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
