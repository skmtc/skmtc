import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import type { SwiftParameter } from '@/src/SwiftParameter.ts'

/** Constructor arguments for {@link SwiftInitializer}. */
export type SwiftInitializerArgs = {
  parameters: (SwiftParameter | Maybe<SwiftParameter>)[]
  statements: (Stringable | Maybe<Stringable>)[]
  /** Whether code outside the module can call the initializer. Defaults to `true`. */
  exported?: boolean
}

/**
 * An initializer of a struct or a class.
 *
 * ```swift
 * public init(
 *     id: String,
 *     notes: String? = nil
 * ) {
 *     self.id = id
 *     self.notes = notes
 * }
 * ```
 *
 * Swift writes an initializer for a struct itself, but only for code of
 * the same module. A `public` struct needs one that is written out. With
 * no parameter it is `public init() {}`.
 */
export class SwiftInitializer {
  access: SwiftAccess
  parameters: List<SwiftParameter>
  indentedParameters: SwiftIndented
  body: SwiftBlock

  constructor({ parameters, statements, exported }: SwiftInitializerArgs) {
    this.access = new SwiftAccess({ exported })
    this.parameters = new List(parameters, ',\n')
    this.indentedParameters = new SwiftIndented(this.parameters)
    this.body = new SwiftBlock(statements)
  }

  toString(): string {
    return this.parameters.isNothing()
      ? `${this.access}init() ${this.body}`
      : `${this.access}init(
${this.indentedParameters}
) ${this.body}`
  }
}
