import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link PhpList}. `undefined` and `null` are absent items. */
export type PhpListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link PhpList}. */
export type PhpListOptions = {
  /** What stands between two items. */
  separator: string
  /** What stands after each item, the last one too. Defaults to nothing. */
  terminator?: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class PhpList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string
  terminator: string

  constructor(items: PhpListItem<Item>[], { separator, terminator = '' }: PhpListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
    this.terminator = terminator
  }

  /** `a, b, c`: the arguments of a call, the parameters of a function on one line. */
  static toArguments<Item extends Stringable>(items: PhpListItem<Item>[]): PhpList<Item> {
    return new PhpList(items, { separator: ', ' })
  }

  /** One item on each line: the cases of an enum, the statements of a method. */
  static toLines<Item extends Stringable>(items: PhpListItem<Item>[]): PhpList<Item> {
    return new PhpList(items, { separator: '\n' })
  }

  /**
   * One item on each line, with a comma after each: the parameters of a
   * constructor, the entries of an array, the arguments of a call that is
   * written on several lines. PER Coding Style puts a comma after the last
   * item too.
   */
  static toCommaLines<Item extends Stringable>(items: PhpListItem<Item>[]): PhpList<Item> {
    return new PhpList(items, { separator: '\n', terminator: ',' })
  }

  /** `Cat|Dog`: the members of a union type. */
  static toUnion<Item extends Stringable>(items: PhpListItem<Item>[]): PhpList<Item> {
    return new PhpList(items, { separator: '|' })
  }

  /** A blank line between the items: the members of a class, the parts of a file. */
  static toParagraphs<Item extends Stringable>(items: PhpListItem<Item>[]): PhpList<Item> {
    return new PhpList(items, { separator: '\n\n' })
  }

  toString(): string {
    return this.values.map((value) => `${value}${this.terminator}`).join(this.separator)
  }
}
