import type { Stringable } from "@skmtc/core/Stringable";
import { GoBlock } from "@/src/GoBlock.ts";
import type { GoListItem } from "@/src/GoList.ts";

/** Constructor arguments for {@link GoIf}. */
export type GoIfArgs = {
  condition: Stringable;
  statements: GoListItem<Stringable>[];
};

/**
 * An `if` statement:
 *
 * ```go
 * if err != nil {
 * 	return nil, err
 * }
 * ```
 */
export class GoIf {
  condition: Stringable;
  body: GoBlock;

  constructor({ condition, statements }: GoIfArgs) {
    this.condition = condition;
    this.body = new GoBlock(statements, { separator: "\n" });
  }

  toString(): string {
    return `if ${this.condition} ${this.body}`;
  }
}
