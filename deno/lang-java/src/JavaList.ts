import type { Stringable } from '@skmtc/core/Stringable'

/** An item of a {@link JavaList}. `undefined` and `null` are absent items. */
export type JavaListItem<Item extends Stringable> = Item | undefined | null

/** Options for {@link JavaList}. */
export type JavaListOptions = {
  separator: string
}

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class JavaList<Item extends Stringable = Stringable> {
  values: Item[]
  separator: string

  constructor(items: JavaListItem<Item>[], { separator }: JavaListOptions) {
    this.values = items.filter((item): item is Item => item !== undefined && item !== null)
    this.separator = separator
  }

  /** `a, b, c`: the arguments of a call, of an annotation, of a generic type. */
  static toArguments<Item extends Stringable>(items: JavaListItem<Item>[]): JavaList<Item> {
    return new JavaList(items, { separator: ', ' })
  }

  /** One item on each line, with a comma between: components, constants. */
  static toCommaLines<Item extends Stringable>(items: JavaListItem<Item>[]): JavaList<Item> {
    return new JavaList(items, { separator: ',\n' })
  }

  /** One item on each line: the imports of a file, the statements of a method. */
  static toLines<Item extends Stringable>(items: JavaListItem<Item>[]): JavaList<Item> {
    return new JavaList(items, { separator: '\n' })
  }

  /** A blank line between the items: the members of a type, the parts of a file. */
  static toParagraphs<Item extends Stringable>(items: JavaListItem<Item>[]): JavaList<Item> {
    return new JavaList(items, { separator: '\n\n' })
  }

  toString(): string {
    return this.values.join(this.separator)
  }
}
