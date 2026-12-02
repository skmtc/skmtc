import type { Stringable } from "@skmtc/core/Stringable";
import { GoComment } from "@/src/GoComment.ts";
import { GoIndented } from "@/src/GoIndented.ts";
import { GoList, type GoListItem } from "@/src/GoList.ts";

/** Constructor arguments for {@link GoConstBlock}. */
export type GoConstBlockArgs = {
  description?: string;
  constants: GoListItem<Stringable>[];
};

/**
 * A group of constants, with its comment above it:
 *
 * ```go
 * // The values of PetStatus.
 * const (
 * 	PetStatusAvailable PetStatus = "available"
 * 	PetStatusSold PetStatus = "sold"
 * )
 * ```
 */
export class GoConstBlock {
  comment: GoComment;
  constants: GoIndented;

  constructor({ description, constants }: GoConstBlockArgs) {
    this.comment = new GoComment(description);
    this.constants = new GoIndented(GoList.toLines(constants));
  }

  toString(): string {
    return `${this.comment}const (
${this.constants}
)`;
  }
}

/** Constructor arguments for {@link GoConstant}. */
export type GoConstantArgs = {
  name: string;
  type: Stringable;
  value: Stringable;
};

/** One constant of a {@link GoConstBlock}: `PetStatusSold PetStatus = "sold"`. */
export class GoConstant {
  name: string;
  type: Stringable;
  value: Stringable;

  constructor({ name, type, value }: GoConstantArgs) {
    this.name = name;
    this.type = type;
    this.value = value;
  }

  toString(): string {
    return `${this.name} ${this.type} = ${this.value}`;
  }
}
