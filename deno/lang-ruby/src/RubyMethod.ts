import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { RubyBody } from '@/src/RubyBody.ts'
import { RubyComment } from '@/src/RubyComment.ts'

/** Constructor arguments for {@link RubyMethod}. */
export type RubyMethodArgs = {
  name: string
  /** Whether the method is one of the class itself: `def self.from_hash`. */
  singleton?: boolean
  parameters?: (Stringable | Maybe<Stringable>)[]
  statements: (Stringable | Maybe<Stringable>)[]
  /** The comment above the method, its description and its YARD tags, or `nothing` for a method with none. */
  documentation: Maybe<Stringable>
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
  singleton: boolean
  value: RubyMethodValue
  comment: RubyComment

  constructor({ name, singleton = false, parameters, statements, documentation }: RubyMethodArgs) {
    this.name = name
    this.singleton = singleton
    this.value = new RubyMethodValue({ parameters, statements })
    this.comment = new RubyComment(documentation)
  }

  toString(): string {
    return this.singleton
      ? `${this.comment}def self.${this.name}${this.value}`
      : `${this.comment}def ${this.name}${this.value}`
  }
}

/** Constructor arguments for {@link RubyMethodValue}. */
export type RubyMethodValueArgs = {
  parameters?: (Stringable | Maybe<Stringable>)[]
  statements: (Stringable | Maybe<Stringable>)[]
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
  /** The value of the parameter when the caller gives none. With `nothing`, the caller must give one. */
  defaultValue: Maybe<Stringable>
}

/** The default of a parameter that the caller gives by its place: the ` = nil` of `body = nil`. */
export class RubyPositionalDefault {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/**
 * A parameter that the caller gives by its place: `pet_id` for one that
 * the caller must give, and `body = nil` for one with a default.
 */
export class RubyPositionalParameter {
  name: string
  defaultValue: Maybe<RubyPositionalDefault>

  constructor({ name, defaultValue }: RubyPositionalParameterArgs) {
    this.name = name

    this.defaultValue = defaultValue
      .map(value => new RubyPositionalDefault(value))
  }

  toString(): string {
    return `${this.name}${this.defaultValue}`
  }
}

/** The parameters of a method in parentheses: `(id:, name: nil)`, or nothing for none. */
export class RubyParameters {
  parameters: List

  constructor(parameters: (Stringable | Maybe<Stringable>)[]) {
    this.parameters = new List(parameters)
  }

  toString(): string {
    return this.parameters.isNothing() ? '' : `(${this.parameters})`
  }
}

/** Constructor arguments for {@link RubyKeywordParameter}. */
export type RubyKeywordParameterArgs = {
  name: string
  /** The value of the parameter when the caller gives none. With `nothing`, the caller must give one. */
  defaultValue: Maybe<Stringable>
}

/** The default of a keyword parameter: the ` nil` of `notes: nil`. */
export class RubyKeywordDefault {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` ${this.value}`
  }
}

/**
 * A keyword parameter: `id:` for one that the caller must give, and
 * `notes: nil` for one with a default.
 */
export class RubyKeywordParameter {
  name: string
  defaultValue: Maybe<RubyKeywordDefault>

  constructor({ name, defaultValue }: RubyKeywordParameterArgs) {
    this.name = name

    this.defaultValue = defaultValue
      .map(value => new RubyKeywordDefault(value))
  }

  toString(): string {
    return `${this.name}:${this.defaultValue}`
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

/**
 * The parameter that takes every other argument by its place, and the
 * argument that passes them on: `*args`, or `*` alone for arguments that
 * the method does not read.
 */
export class RubySplat {
  name: string

  constructor(name: string = '') {
    this.name = name
  }

  toString(): string {
    return `*${this.name}`
  }
}
