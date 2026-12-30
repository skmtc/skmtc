import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftStringLiteral } from '@/src/SwiftStringLiteral.ts'

/**
 * The attributes above a declaration, one on each line, with a line break
 * after the last.
 *
 * ```swift
 * @available(*, deprecated)
 * public func getApiPets() async throws -> [Pet] { … }
 * ```
 *
 * With no attribute it renders nothing.
 */
export class SwiftAttributes {
  attributes: List

  constructor(attributes: (Stringable | Maybe<Stringable>)[]) {
    this.attributes = new List(attributes, '\n')
  }

  toString(): string {
    return this.attributes.isNothing()
      ? ''
      : `${this.attributes}
`
  }
}

/**
 * The attribute of a declaration that a caller is not to use any more.
 * The Swift compiler gives a warning where code reads the declaration.
 * The warning shows the message, when there is one.
 *
 * ```swift
 * @available(*, deprecated)
 * @available(*, deprecated, message: "Use getApiPets.")
 * ```
 */
export class SwiftDeprecated {
  message: Maybe<SwiftDeprecatedMessage>

  constructor(message: Maybe<string>) {
    this.message = message.map(text => new SwiftDeprecatedMessage(text))
  }

  toString(): string {
    return `@available(*, deprecated${this.message})`
  }
}

/** What the warning of a deprecated declaration says: `, message: "Use getApiPets."`. */
export class SwiftDeprecatedMessage {
  text: SwiftStringLiteral

  constructor(text: string) {
    this.text = new SwiftStringLiteral(text)
  }

  toString(): string {
    return `, message: ${this.text}`
  }
}

/**
 * A value that has attributes above its declaration. Swift writes an
 * attribute above a declaration, where the value cannot render it. A
 * value that implements this type gives its attributes to its
 * definition: it has a field named `attributes` that holds a
 * {@link SwiftAttributes}.
 */
export type SwiftAttributed = {
  attributes: SwiftAttributes
}

/** Whether a definition's value carries attributes for its declaration. */
export const isSwiftAttributed = (value: unknown): value is SwiftAttributed =>
  Reflect.get(Object(value), 'attributes') instanceof SwiftAttributes
