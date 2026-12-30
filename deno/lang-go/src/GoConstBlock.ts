import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { GoComment } from '@/src/GoComment.ts'
import { GoIndented } from '@/src/GoIndented.ts'

/** Constructor arguments for {@link GoConstBlock}. */
export type GoConstBlockArgs = {
  /** The comment above the block, or `nothing`. */
  description: Maybe<Stringable>
  constants: (Stringable | Maybe<Stringable>)[]
}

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
  comment: GoComment
  constants: GoIndented

  constructor({ description, constants }: GoConstBlockArgs) {
    this.comment = new GoComment(description)
    this.constants = new GoIndented(new List(constants, '\n'))
  }

  toString(): string {
    return `${this.comment}const (
${this.constants}
)`
  }
}

/** Constructor arguments for {@link GoConstant}. */
export type GoConstantArgs = {
  name: string
  type: Stringable
  value: Stringable
}

/** One constant of a {@link GoConstBlock}: `PetStatusSold PetStatus = "sold"`. */
export class GoConstant {
  name: string
  type: Stringable
  value: Stringable

  constructor({ name, type, value }: GoConstantArgs) {
    this.name = name
    this.type = type
    this.value = value
  }

  toString(): string {
    return `${this.name} ${this.type} = ${this.value}`
  }
}
