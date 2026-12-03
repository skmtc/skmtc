import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link RubyList}. `undefined` and `null` are absent items. */
export type RubyListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link RubyList}. */
export type RubyListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class RubyList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: RubyListItem<Item>[], { separator }: RubyListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: arguments, parameters, the members of `Data.define`. */
  static toArguments<Item extends Stringable>(items: RubyListItem<Item>[]): RubyList<Item> {
    return new RubyList(items, { separator: ', ' })
  }

  /** One item on each line: the statements of a body, the constants of a module. */
  static toLines<Item extends Stringable>(items: RubyListItem<Item>[]): RubyList<Item> {
    return new RubyList(items, { separator: '\n' })
  }

  /** One item on each line, with a comma between: the pairs of a hash, keyword arguments. */
  static toEntries<Item extends Stringable>(items: RubyListItem<Item>[]): RubyList<Item> {
    return new RubyList(items, { separator: ',\n' })
  }

  /** A blank line between the items: the methods of a class, the declarations of a file. */
  static toParagraphs<Item extends Stringable>(items: RubyListItem<Item>[]): RubyList<Item> {
    return new RubyList(items, { separator: '\n\n' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}

/**
 * A list that reads its items when it renders, for an array that grows
 * after the constructor: the classes that a class holds arrive while its
 * members are built. `undefined` and `null` are absent items.
 */
export class RubyLateList<Item extends Stringable = Stringable> {
  items: RubyListItem<Item>[]
  separator: string

  constructor(items: RubyListItem<Item>[], { separator }: RubyListOptions) {
    this.items = items
    this.separator = separator
  }

  toString(): string {
    return `${new RubyList(this.items, { separator: this.separator })}`
  }
}
