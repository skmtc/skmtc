import type { Stringable } from '@skmtc/core/Stringable'

/** An item of an {@link ErlangList}. `undefined` and `null` are absent items. */
export type ErlangListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link ErlangList}. */
export type ErlangListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class ErlangList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: ErlangListItem<Item>[], { separator }: ErlangListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: arguments, parameters, the names of an export. */
  static toArguments<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: ', ' })
  }

  /** `a | b | c`: the members of a union type. */
  static toUnion<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: ' | ' })
  }

  /** A comma and a line break between the items: the fields of a map, the expressions of a body. */
  static toSequence<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: ',\n' })
  }

  /** A semicolon and a line break between the items: the clauses of a `case` or a `fun`. */
  static toClauses<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: ';\n' })
  }

  /** One item on each line: the attributes of a module. */
  static toLines<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: '\n' })
  }

  /** A blank line between the items: the forms of a module. */
  static toParagraphs<Item extends Stringable>(items: ErlangListItem<Item>[]): ErlangList<Item> {
    return new ErlangList(items, { separator: '\n\n' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
