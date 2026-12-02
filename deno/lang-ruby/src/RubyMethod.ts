import type { Stringable } from '@skmtc/core/dsl'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyComment } from '@/src/RubyComment.ts'
import { RubyList, type RubyListItem } from '@/src/RubyList.ts'

/** Constructor arguments for {@link RubyMethod}. */
export type RubyMethodArgs = {
  /** The name as the head writes it: `to_h`, or `self.from_hash` for a method of the class. */
  name: string
  parameters?: RubyListItem<Stringable>[]
  statements: RubyListItem<Stringable>[]
  /** The comment above the method: its description and its YARD tags. */
  documentation?: Stringable
}

/**
 * A method, with the comment above it:
 *
 * ```ruby
 * # @return [Hash] The JSON object.
 * def to_h
 *   { "id" => id }
 * end
 * ```
 *
 * A method with no parameter has no parentheses, as Ruby code writes it.
 */
export class RubyMethod {
  name: string
  parameters: RubyParameters
  body: RubyBody
  comment: RubyComment

  constructor({ name, parameters = [], statements, documentation }: RubyMethodArgs) {
    this.name = name
    this.parameters = new RubyParameters(parameters)
    this.body = new RubyBody(statements, { separator: '\n' })
    this.comment = new RubyComment(documentation)
  }

  toString(): string {
    return `${this.comment}def ${this.name}${this.parameters}${this.body}`
  }
}

/** The parameters of a method in parentheses: `(id:, name: nil)`, or nothing for none. */
export class RubyParameters {
  parameters: RubyList

  constructor(parameters: RubyListItem<Stringable>[]) {
    this.parameters = RubyList.toArguments(parameters)
  }

  toString(): string {
    return this.parameters.values.length === 0 ? '' : `(${this.parameters})`
  }
}

/** Constructor arguments for {@link RubyKeywordParameter}. */
export type RubyKeywordParameterArgs = {
  name: string
  /** The value of the parameter when the caller gives none. With none, the caller must give one. */
  defaultValue?: Stringable
}

/**
 * A keyword parameter: `id:` for one that the caller must give, and
 * `notes: nil` for one with a default.
 */
export class RubyKeywordParameter {
  name: string
  defaultValue: Stringable | undefined

  constructor({ name, defaultValue }: RubyKeywordParameterArgs) {
    this.name = name
    this.defaultValue = defaultValue
  }

  toString(): string {
    return this.defaultValue === undefined ? `${this.name}:` : `${this.name}: ${this.defaultValue}`
  }
}
