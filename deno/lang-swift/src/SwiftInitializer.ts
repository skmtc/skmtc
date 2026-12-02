import type { Stringable } from '@skmtc/core/dsl'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import { SwiftBlock } from '@/src/SwiftBlock.ts'
import { SwiftIndented } from '@/src/SwiftIndented.ts'
import { SwiftList, type SwiftListItem } from '@/src/SwiftList.ts'

/** Constructor arguments for {@link SwiftParameter}. */
export type SwiftParameterArgs = {
  /** The name, as {@link import('@/src/SwiftName.ts').SwiftName.toMember} gives it. */
  name: string
  type: Stringable
  /** The value of the parameter when the caller gives none: `nil`. */
  defaultValue?: Stringable
}

/** A parameter of an initializer or a function: `id: String`, or `notes: String? = nil`. */
export class SwiftParameter {
  name: string
  type: Stringable
  defaultValue: Stringable | undefined

  constructor({ name, type, defaultValue }: SwiftParameterArgs) {
    this.name = name
    this.type = type
    this.defaultValue = defaultValue
  }

  toString(): string {
    return this.defaultValue === undefined
      ? `${this.name}: ${this.type}`
      : `${this.name}: ${this.type} = ${this.defaultValue}`
  }
}

/** Constructor arguments for {@link SwiftInitializer}. */
export type SwiftInitializerArgs = {
  parameters: SwiftListItem<SwiftParameter>[]
  statements: SwiftListItem<Stringable>[]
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
  parameters: SwiftList<SwiftParameter>
  body: SwiftBlock

  constructor({ parameters, statements, exported }: SwiftInitializerArgs) {
    this.access = new SwiftAccess({ exported })
    this.parameters = SwiftList.toParameters(parameters)
    this.body = new SwiftBlock(statements)
  }

  toString(): string {
    return this.parameters.values.length === 0
      ? `${this.access}init() ${this.body}`
      : `${this.access}init(
${new SwiftIndented(this.parameters)}
) ${this.body}`
  }
}
