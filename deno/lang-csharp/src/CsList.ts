import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link CsList}. `undefined` and `null` are absent items. */
export type CsListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link CsList}. */
export type CsListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class CsList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: CsListItem<Item>[], { separator }: CsListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: arguments, parameters, type arguments. */
  static toArguments<Item extends Stringable>(items: CsListItem<Item>[]): CsList<Item> {
    return new CsList(items, { separator: ', ' })
  }

  /** One item on each line: the attributes of a property, the usings of a file. */
  static toLines<Item extends Stringable>(items: CsListItem<Item>[]): CsList<Item> {
    return new CsList(items, { separator: '\n' })
  }

  /** A blank line between the items: the properties of a record, the declarations of a file. */
  static toParagraphs<Item extends Stringable>(items: CsListItem<Item>[]): CsList<Item> {
    return new CsList(items, { separator: '\n\n' })
  }

  /** A comma and a blank line between the items: the members of an enum. */
  static toMembers<Item extends Stringable>(items: CsListItem<Item>[]): CsList<Item> {
    return new CsList(items, { separator: ',\n\n' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
