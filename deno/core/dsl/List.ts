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
  readonly items: readonly Maybe<T>[]
  /** What goes between two present items. */
  readonly separator: string

  /**
   * @param items The items, present or absent.
   * @param separator What goes between two present items. Defaults to `', '`.
   */
  constructor(items: readonly Maybe<T>[], separator: string = ', ') {
    this.items = items
    this.separator = separator
  }

  /** True when no item is present. */
  isNothing(): boolean {
    return this.items.every(isNothing)
  }

  /** The present items, joined by the separator. */
  toString(): string {
    return this.items.filter(item => !isNothing(item)).join(this.separator)
  }
}
