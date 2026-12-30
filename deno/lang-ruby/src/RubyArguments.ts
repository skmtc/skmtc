import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyIndented } from '@/src/RubyIndented.ts'

/**
 * The arguments of a call, one on each line:
 *
 * ```ruby
 * new(
 *   id: hash["id"],
 *   name: hash["name"]
 * )
 * ```
 *
 * It renders from `(` to `)`, and `()` for no argument.
 */
export class RubyArguments {
  values: List

  constructor(values: (Stringable | Maybe<Stringable>)[]) {
    this.values = new List(values, ',\n')
  }

  toString(): string {
    return this.values.isNothing()
      ? '()'
      : `(
${new RubyIndented(this.values)}
)`
  }
}

/** Constructor arguments for {@link RubyCall}. */
export type RubyCallArgs = {
  /** What is called: `new`, `escape`. */
  name: string
  /**
   * The arguments: a {@link RubyArguments} for one on each line, or a
   * {@link import('@/src/RubyExpression.ts').RubyInlineArguments} for
   * all on one line.
   */
  arguments: Stringable
}

/** A call with no receiver: the name, then its arguments. `escape(pet_id)`. */
export class RubyCall {
  name: string
  arguments: Stringable

  constructor({ name, arguments: values }: RubyCallArgs) {
    this.name = name
    this.arguments = values
  }

  toString(): string {
    return `${this.name}${this.arguments}`
  }
}

/** Constructor arguments for {@link RubyKeywordArgument}. */
export type RubyKeywordArgumentArgs = {
  name: string
  value: Stringable
}

/** A keyword argument of a call: `id: hash["id"]`. */
export class RubyKeywordArgument {
  name: string
  value: Stringable

  constructor({ name, value }: RubyKeywordArgumentArgs) {
    this.name = name
    this.value = value
  }

  toString(): string {
    return `${this.name}: ${this.value}`
  }
}
