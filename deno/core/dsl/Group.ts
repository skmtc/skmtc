import type { Stringable } from '@/dsl/Stringable.ts'
import type { List } from '@/dsl/List.ts'
import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'

/**
 * A {@link List} between two bookends: `(a, b)`, `[a, b]`, `_a, b_`.
 *
 * Build it with {@link Group.from}, which gives `nothing` for a list with no
 * present item, so empty bookends are never written. A parent `List` then
 * drops the absent group, and a template renders it as `''`.
 *
 * @example
 * ```ts
 * import { Group, List, nothing } from '@skmtc/core'
 *
 * const shown = `${Group.from(new List(['a', 'b']), '(', ')')}`   // '(a, b)'
 * const empty = `${Group.from(new List([nothing]), '(', ')')}`    // ''
 * ```
 */
export class Group<T extends Stringable = Stringable> {
  /** What comes before the items. */
  readonly open: string
  /** The items: at least one is present. */
  readonly items: List<T>
  /** What comes after the items. */
  readonly close: string

  private constructor(items: List<T>, open: string, close: string) {
    this.items = items
    this.open = open
    this.close = close
  }

  /**
   * The items between `open` and `close`: `nothing` when no item is present.
   *
   * @param items The items.
   * @param open What comes before the items, such as `'('`.
   * @param close What comes after the items, such as `')'`.
   */
  static from<T extends Stringable>(items: List<T>, open: string, close: string): Maybe<Group<T>> {
    return items.isNothing() ? nothing : new Present(new Group(items, open, close))
  }

  /** The bookends around the present items. */
  toString(): string {
    return `${this.open}${this.items}${this.close}`
  }
}
