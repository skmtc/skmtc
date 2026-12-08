import type { Stringable } from '@/dsl/Stringable.ts'
import { isNothing, type Maybe } from '@/dsl/Nothing.ts'

/**
 * Items joined by a separator.
 *
 * `toString()` drops each absent item, with its separator: a {@link Nothing},
 * and a `List` with no present item. It reads presence from the items' state
 * and never renders an item to find out. `''` is a value, and keeps its
 * separator.
 *
 * A `List` with no present item is absent too, so a parent `List` drops it.
 * A `List` has no bookends.
 *
 * @example
 * ```ts
 * import { List, nothing } from '@skmtc/core'
 *
 * const dropped = `${new List(['a', nothing, 'b'])}`              // 'a, b'
 * const lines = `${new List(['a', 'b'], '\n')}`                    // 'a\nb'
 * const nested = `${new List(['a', new List([nothing]), 'b'])}`   // 'a, b'
 * ```
 */
export class List<T extends Stringable = Stringable> {
  /** The items, present or absent. */
  readonly items: readonly (T | Maybe<T>)[]
  /** What goes between two present items. */
  readonly separator: string

  /**
   * @param items The items, present or absent.
   * @param separator What goes between two present items. Defaults to `', '`.
   */
  constructor(items: readonly (T | Maybe<NoInfer<T>>)[], separator: string = ', ') {
    this.items = items
    this.separator = separator
  }

  /**
   * A list made from values that can be absent: each value becomes an item
   * through `toItem`, and absent values give an empty list. Use it where
   * "absent" and "no values" render the same, such as an enum shown in docs.
   *
   * @example
   * ```ts
   * import { List, nothing } from '@skmtc/core'
   *
   * const shown = `${List.from(['a', 'b'], value => `\`${value}\``)}`   // '`a`, `b`'
   * const empty = List.from(nothing, value => `${value}`).isNothing()   // true
   * ```
   *
   * @param values The values: `nothing` when there are none.
   * @param toItem The item for one value, or `nothing` to leave it out.
   * @param separator What goes between two present items. Defaults to `', '`.
   */
  static from<Value, T extends Stringable>(
    values: Maybe<readonly Value[]>,
    toItem: (value: Value) => T | Maybe<NoInfer<T>>,
    separator: string = ', '
  ): List<T> {
    return new List(values.map(present => present.map(toItem)).valueOr([]), separator)
  }

  /** True when no item is present. */
  isNothing(): boolean {
    return this.items.every(isNothing)
  }

  /** The present items, joined by the separator. */
  toString(): string {
    const texts: string[] = []

    for (const item of this.items) {
      if (!isNothing(item)) {
        texts.push(`${item}`)
      }
    }

    return texts.join(this.separator)
  }
}
