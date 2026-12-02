import type { Stringable } from "@skmtc/core/Stringable";
import { GoIndented } from "@/src/GoIndented.ts";
import { GoList, type GoListItem } from "@/src/GoList.ts";

/** Options for {@link GoBlock}. */
export type GoBlockOptions = {
  /** What stands between two statements. Defaults to a blank line. */
  separator?: string;
};

/**
 * A block in braces: the body of a function, of an `if`, of a struct.
 *
 * ```go
 * {
 * 	u := "pets"
 *
 * 	return s.client.Do(req, nil)
 * }
 * ```
 *
 * It reads its statements when it renders, so a list that grows after the
 * constructor (the members of an Index) is complete in the output. A block
 * with no statements renders `{}`.
 */
export class GoBlock {
  statements: GoListItem<Stringable>[];
  separator: string;

  constructor(
    statements: GoListItem<Stringable>[],
    { separator = "\n\n" }: GoBlockOptions = {},
  ) {
    this.statements = statements;
    this.separator = separator;
  }

  toString(): string {
    const statements = new GoList(this.statements, {
      separator: this.separator,
    });

    return statements.values.length === 0 ? "{}" : `{
${new GoIndented(statements)}
}`;
  }
}
