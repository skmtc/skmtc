import type { Stringable } from '@skmtc/core/Stringable'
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
  value: RubyMethodValue
  comment: RubyComment

  constructor({ name, parameters, statements, documentation }: RubyMethodArgs) {
    this.name = name
    this.value = new RubyMethodValue({ parameters, statements })
    this.comment = new RubyComment(documentation)
  }

  toString(): string {
    return `${this.comment}def ${this.name}${this.value}`
  }
}

/** Constructor arguments for {@link RubyMethodValue}. */
export type RubyMethodValueArgs = {
  parameters?: RubyListItem<Stringable>[]
  statements: RubyListItem<Stringable>[]
  /** What is between two statements. The default is one line break. */
  separator?: string
}

/**
 * What a method renders after its name: the parameters, the statements
 * and the `end`.
 *
 * ```ruby
 * (pet_id, limit: nil)
 *   …
 * end
 * ```
 *
 * It is the value of a `method` definition, whose identifier renders
 * `def get_pet`. A method with no parameter has no parentheses.
 */
export class RubyMethodValue {
  parameters: RubyParameters
  body: RubyBody

  constructor({ parameters = [], statements, separator = '\n' }: RubyMethodValueArgs) {
    this.parameters = new RubyParameters(parameters)
    this.body = new RubyBody(statements, { separator })
  }

  toString(): string {
    return `${this.parameters}${this.body}`
  }
}

/** Constructor arguments for {@link RubyPositionalParameter}. */
export type RubyPositionalParameterArgs = {
  name: string
  /** The value of the parameter when the caller gives none. With none, the caller must give one. */
  defaultValue?: Stringable
}

/**
 * A parameter that the caller gives by its place: `pet_id` for one that
 * the caller must give, and `body = nil` for one with a default.
 */
export class RubyPositionalParameter {
  name: string
  defaultValue: Stringable | undefined

  constructor({ name, defaultValue }: RubyPositionalParameterArgs) {
    this.name = name
    this.defaultValue = defaultValue
  }

  toString(): string {
    return this.defaultValue === undefined ? this.name : `${this.name} = ${this.defaultValue}`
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

/**
 * The call of the method of the same name in the class above. With no
 * argument and no parentheses, it passes each parameter on.
 */
export class RubySuper {
  toString(): string {
    return 'super'
  }
}
