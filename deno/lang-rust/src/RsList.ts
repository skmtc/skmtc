import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link RsList}. `undefined` and `null` are absent items. */
export type RsListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link RsList}. */
export type RsListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class RsList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: RsListItem<Item>[], { separator }: RsListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: the arguments of an attribute or of a generic type. */
  static toArguments<Item extends Stringable>(items: RsListItem<Item>[]): RsList<Item> {
    return new RsList(items, { separator: ', ' })
  }

  /** One item on each line: the fields of a struct, the variants of an enum. */
  static toLines<Item extends Stringable>(items: RsListItem<Item>[]): RsList<Item> {
    return new RsList(items, { separator: '\n' })
  }

  /** A blank line between the items: the declarations of a file. */
  static toParagraphs<Item extends Stringable>(items: RsListItem<Item>[]): RsList<Item> {
    return new RsList(items, { separator: '\n\n' })
  }

  /** Nothing between the items: lines that each end with their own line break. */
  static toSequence<Item extends Stringable>(items: RsListItem<Item>[]): RsList<Item> {
    return new RsList(items, { separator: '' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
