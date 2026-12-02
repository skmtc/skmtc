import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link SwiftList}. `undefined` and `null` are absent items. */
export type SwiftListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link SwiftList}. */
export type SwiftListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class SwiftList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: SwiftListItem<Item>[], { separator }: SwiftListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: arguments, the types that a type inherits from. */
  static toArguments<Item extends Stringable>(items: SwiftListItem<Item>[]): SwiftList<Item> {
    return new SwiftList(items, { separator: ', ' })
  }

  /** One item on each line, with a comma between: the parameters of an initializer. */
  static toParameters<Item extends Stringable>(items: SwiftListItem<Item>[]): SwiftList<Item> {
    return new SwiftList(items, { separator: ',\n' })
  }

  /** One item on each line: the properties of a struct, the cases of an enum. */
  static toLines<Item extends Stringable>(items: SwiftListItem<Item>[]): SwiftList<Item> {
    return new SwiftList(items, { separator: '\n' })
  }

  /** A blank line between the items: the members of a type, the declarations of a file. */
  static toParagraphs<Item extends Stringable>(items: SwiftListItem<Item>[]): SwiftList<Item> {
    return new SwiftList(items, { separator: '\n\n' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
