import { List } from '@skmtc/core/List'
import { isNothing, type Maybe, nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/**
 * Items on a line each, with a comma after each one, the last one too: the
 * parameters of a constructor, the items of an array, the arms of a
 * `match`. An item that is nothing is left out.
 *
 * ```php
 * 'id' => $this->id,
 * 'name' => $this->name,
 * ```
 */
export class PhpCommaLines {
  lines: List<PhpCommaLine>

  constructor(items: (Stringable | Maybe<Stringable>)[]) {
    this.lines = new List(
      items.map(item => (isNothing(item) ? nothing : new PhpCommaLine(item))),
      '\n'
    )
  }

  /** True when no item renders. */
  isNothing(): boolean {
    return this.lines.isNothing()
  }

  toString(): string {
    return `${this.lines}`
  }
}

/** One item of {@link PhpCommaLines}, with its comma. */
class PhpCommaLine {
  item: Stringable

  constructor(item: Stringable) {
    this.item = item
  }

  toString(): string {
    return `${this.item},`
  }
}
