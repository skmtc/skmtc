import type { Stringable } from "@skmtc/core/Stringable";

/** An item of a {@link GoList}. `undefined` and `null` are absent items. */
export type GoListItem<Item extends Stringable> = Item | undefined | null;

/** Options for {@link GoList}. */
export type GoListOptions = {
  separator: string;
};

/**
 * A list of producers that joins when it renders, and not before: each
 * item stays a producer until the file is written.
 *
 * `undefined` and `null` are absent items. Every other value renders,
 * `0`, `false` and `''` too.
 */
export class GoList<Item extends Stringable = Stringable> {
  values: Item[];
  separator: string;

  constructor(items: GoListItem<Item>[], { separator }: GoListOptions) {
    this.values = items.filter((item): item is Item =>
      item !== undefined && item !== null
    );
    this.separator = separator;
  }

  /** `a, b, c`: arguments, parameters, results. */
  static toArguments<Item extends Stringable>(
    items: GoListItem<Item>[],
  ): GoList<Item> {
    return new GoList(items, { separator: ", " });
  }

  /** One item on each line: the fields of a struct, the constants of a block. */
  static toLines<Item extends Stringable>(
    items: GoListItem<Item>[],
  ): GoList<Item> {
    return new GoList(items, { separator: "\n" });
  }

  /** A blank line between the items: the steps of a function, the declarations of a file. */
  static toParagraphs<Item extends Stringable>(
    items: GoListItem<Item>[],
  ): GoList<Item> {
    return new GoList(items, { separator: "\n\n" });
  }

  toString(): string {
    return this.values.join(this.separator);
  }
}
