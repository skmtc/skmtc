import type { Stringable } from '@skmtc/core/dsl'
import { RubyIndented } from '@/src/RubyIndented.ts'
import { RubyList, type RubyListItem } from '@/src/RubyList.ts'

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
  values: RubyList

  constructor(values: RubyListItem<Stringable>[]) {
    this.values = RubyList.toEntries(values)
  }

  toString(): string {
    return this.values.values.length === 0
      ? '()'
      : `(
${new RubyIndented(this.values)}
)`
  }
}

/** Constructor arguments for {@link RubyCall}. */
export type RubyCallArgs = {
  /** What is called: `new`, `Pet.new`. */
  name: string
  values: RubyListItem<Stringable>[]
}

/** A call with one argument on each line: the name, then its {@link RubyArguments}. */
export class RubyCall {
  name: string
  values: RubyArguments

  constructor({ name, values }: RubyCallArgs) {
    this.name = name
    this.values = new RubyArguments(values)
  }

  toString(): string {
    return `${this.name}${this.values}`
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
