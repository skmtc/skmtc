import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftList, type SwiftListItem } from '@/src/SwiftList.ts'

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
  attributes: SwiftList

  constructor(attributes: SwiftListItem<Stringable>[]) {
    this.attributes = SwiftList.toLines(attributes)
  }

  toString(): string {
    return this.attributes.values.length === 0
      ? ''
      : `${this.attributes}
`
  }
}

/**
 * The attribute of a declaration that a caller is not to use any more.
 * The Swift compiler gives a warning where code reads the declaration.
 */
export class SwiftDeprecated {
  toString(): string {
    return '@available(*, deprecated)'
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
  typeof value === 'object' && value !== null && 'attributes' in value &&
  value.attributes instanceof SwiftAttributes
