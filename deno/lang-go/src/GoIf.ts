import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { GoBlock } from '@/src/GoBlock.ts'

/** Constructor arguments for {@link GoIf}. */
export type GoIfArgs = {
  condition: Stringable
  statements: (Stringable | Maybe<Stringable>)[]
}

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
  condition: Stringable
  body: GoBlock

  constructor({ condition, statements }: GoIfArgs) {
    this.condition = condition
    this.body = new GoBlock(statements, { separator: '\n' })
  }

  toString(): string {
    return `if ${this.condition} ${this.body}`
  }
}
