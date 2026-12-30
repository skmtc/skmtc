import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpBlock } from '@/src/PhpBlock.ts'
import { PhpDocBlock } from '@/src/PhpDocBlock.ts'

/** Constructor arguments for {@link PhpEnumCase}. */
export type PhpEnumCaseArgs = {
  /** The PHP name of the case: `PhpName.toCaseName()` gives one. */
  name: string
  /** The value on the wire, as PHP code: a string literal or a number. */
  value: Stringable
  /** The text of the doc comment above the case, or `nothing` for none. */
  description: Maybe<string>
}

/** One case of a backed enum: `case Pending = 'pending';`. */
export class PhpEnumCase {
  name: string
  value: Stringable
  doc: PhpDocBlock

  constructor({ name, value, description }: PhpEnumCaseArgs) {
    this.name = name
    this.value = value
    this.doc = new PhpDocBlock({ description })
  }

  toString(): string {
    return `${this.doc}case ${this.name} = ${this.value};`
  }
}

/** Constructor arguments for {@link PhpEnumValue}. */
export type PhpEnumValueArgs = {
  /** The type of the value of each case. */
  backing: 'string' | 'int'
  cases: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a backed enum renders after its name: the type of its values and
 * its cases.
 *
 * ```php
 * : string
 * {
 *     case Pending = 'pending';
 *     case Shipped = 'shipped';
 * }
 * ```
 *
 * It is the value of an `enum` definition, whose identifier renders
 * `enum OrderStatus`. PHP gives a backed enum `from` and `tryFrom`, and
 * `json_encode` writes a case as its value.
 */
export class PhpEnumValue {
  backing: 'string' | 'int'
  body: PhpBlock

  constructor({ backing, cases }: PhpEnumValueArgs) {
    this.backing = backing
    this.body = new PhpBlock(cases)
  }

  toString(): string {
    return `: ${this.backing}
${this.body}`
  }
}
