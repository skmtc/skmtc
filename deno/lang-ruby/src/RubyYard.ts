import type { Stringable } from '@skmtc/core/dsl'
import { RubyIndented } from '@/src/RubyIndented.ts'

/**
 * The text of a YARD tag, after its type: a space and the text, or
 * nothing for no text. YARD reads a line that is indented as more text
 * of the tag above it, so each line after the first is one level deeper.
 */
export class RubyYardText {
  text: string | undefined

  constructor(text: string | undefined) {
    this.text = text
  }

  toString(): string {
    const text = (this.text ?? '').trim()

    return text === '' ? '' : ` ${`${new RubyIndented(text)}`.trimStart()}`
  }
}

/** Constructor arguments for {@link RubyYardParam}. */
export type RubyYardParamArgs = {
  name: string
  /** The type as YARD writes it: `String`, `Array<Pet>`, `String, nil`. */
  type: Stringable
  description?: string
}

/**
 * The YARD tag of one parameter, for the comment above a method:
 * `@param id [String] The id of the pet.`
 */
export class RubyYardParam {
  name: string
  type: Stringable
  text: RubyYardText

  constructor({ name, type, description }: RubyYardParamArgs) {
    this.name = name
    this.type = type
    this.text = new RubyYardText(description)
  }

  toString(): string {
    return `@param ${this.name} [${this.type}]${this.text}`
  }
}

/** Constructor arguments for {@link RubyYardReturn}. */
export type RubyYardReturnArgs = {
  /** The type as YARD writes it. */
  type: Stringable
  description?: string
}

/**
 * The YARD tag of what a method returns, for the comment above it:
 * `@return [Pet]`
 */
export class RubyYardReturn {
  type: Stringable
  text: RubyYardText

  constructor({ type, description }: RubyYardReturnArgs) {
    this.type = type
    this.text = new RubyYardText(description)
  }

  toString(): string {
    return `@return [${this.type}]${this.text}`
  }
}
