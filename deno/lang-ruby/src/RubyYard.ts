import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { toProse } from '@skmtc/core/toProse'
import { RubyIndented } from '@/src/RubyIndented.ts'

/**
 * The text of a YARD tag, after its type: a space and the text. A tag
 * with no text holds a `Nothing` in place of it. YARD reads a line that
 * is indented as more text of the tag above it, so each line after the
 * first is one level deeper.
 */
export class RubyYardText {
  text: RubyIndented

  constructor(text: string) {
    this.text = new RubyIndented(text)
  }

  toString(): string {
    return ` ${`${this.text}`.trimStart()}`
  }
}

/** Constructor arguments for {@link RubyYardParam}. */
export type RubyYardParamArgs = {
  name: string
  /** The type as YARD writes it: `String`, `Array<Pet>`, `String, nil`. */
  type: Stringable
  /** The text after the type, or `nothing` for a tag with none. */
  description: Maybe<string>
}

/**
 * The YARD tag of one parameter, for the comment above a method:
 * `@param id [String] The id of the pet.`
 */
export class RubyYardParam {
  name: string
  type: Stringable
  /** `nothing` for a description that is absent or empty. */
  text: Maybe<RubyYardText>

  constructor({ name, type, description }: RubyYardParamArgs) {
    this.name = name
    this.type = type

    this.text = description
      .map(text => toProse(text))
      .map(text => new RubyYardText(text))
  }

  toString(): string {
    return `@param ${this.name} [${this.type}]${this.text}`
  }
}

/** Constructor arguments for {@link RubyYardReturn}. */
export type RubyYardReturnArgs = {
  /** The type as YARD writes it. */
  type: Stringable
  /** The text after the type, or `nothing` for a tag with none. */
  description: Maybe<string>
}

/**
 * The YARD tag of what a method returns, for the comment above it:
 * `@return [Pet]`
 */
export class RubyYardReturn {
  type: Stringable
  /** `nothing` for a description that is absent or empty. */
  text: Maybe<RubyYardText>

  constructor({ type, description }: RubyYardReturnArgs) {
    this.type = type

    this.text = description
      .map(text => toProse(text))
      .map(text => new RubyYardText(text))
  }

  toString(): string {
    return `@return [${this.type}]${this.text}`
  }
}

/** Constructor arguments for {@link RubyYardAttribute}. */
export type RubyYardAttributeArgs = {
  name: string
  /** The type as YARD writes it. */
  type: Stringable
  /** The text after the type, or `nothing` for a tag with none. */
  description: Maybe<string>
}

/**
 * The YARD directive of one member that code can read, for the comment
 * above a `Data` class:
 *
 * ```ruby
 * # @!attribute [r] id
 * #   @return [String] The id of the pet.
 * ```
 */
export class RubyYardAttribute {
  name: string
  returns: RubyIndented

  constructor({ name, type, description }: RubyYardAttributeArgs) {
    this.name = name
    this.returns = new RubyIndented(new RubyYardReturn({ type, description }))
  }

  toString(): string {
    return `@!attribute [r] ${this.name}
${this.returns}`
  }
}

/** The YARD type of an array: `Array<Pet>`. */
export class RubyYardArray {
  items: Stringable

  constructor(items: Stringable) {
    this.items = items
  }

  toString(): string {
    return `Array<${this.items}>`
  }
}

/** The YARD type of a hash with string keys: `Hash{String => Integer}`. */
export class RubyYardHash {
  values: Stringable

  constructor(values: Stringable) {
    this.values = values
  }

  toString(): string {
    return `Hash{String => ${this.values}}`
  }
}

/** Constructor arguments for {@link RubyYardNilable}. */
export type RubyYardNilableArgs = {
  /** The type as YARD writes it. */
  type: Stringable
  /** Whether the value can be `nil`. */
  nilable: boolean
}

/** A YARD type that can be `nil`: `Pet, nil`. A type that cannot be is written as it is. */
export class RubyYardNilable {
  type: Stringable
  nilable: boolean

  constructor({ type, nilable }: RubyYardNilableArgs) {
    this.type = type
    this.nilable = nilable
  }

  toString(): string {
    return this.nilable ? `${this.type}, nil` : `${this.type}`
  }
}

/**
 * The YARD type of a value that is one of several types: `Cat, Dog`. A
 * type that two members give is written once.
 */
export class RubyYardUnion {
  types: Stringable[]

  constructor(types: Stringable[]) {
    this.types = types
  }

  toString(): string {
    return Array.from(new Set(this.types.map(type => `${type}`))).join(', ')
  }
}
