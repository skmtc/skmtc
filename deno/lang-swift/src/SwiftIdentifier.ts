import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { SwiftAccess } from '@/src/SwiftAccess.ts'
import type { SwiftEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Swift projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to
 * {@link SwiftEntityType}.
 */
export type SwiftIdentifierType = IdentifierType & { type: SwiftEntityType }

/** Constructor arguments for {@link SwiftIdentifier}. */
export type SwiftIdentifierArgs = {
  name: string
  type: SwiftEntityType
  typeName?: string
  /** Whether code outside the module can read the declaration. Defaults to `true`. */
  exported?: boolean
}

/**
 * Swift's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `struct` | `public struct Pet` |
 * | `enum` | `public enum PetStatus` |
 * | `class` | `public final class PetsClient` |
 * | `protocol` | `public protocol Transport` |
 * | `typealias` | `public typealias Tags = ` |
 * | `func` | `public func listPets` |
 *
 * {@link import('@/src/SwiftDefinition.ts').SwiftDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * A declaration that is not `exported` has no access level, which Swift
 * reads as `internal`: only its own module reads it. A generated class is
 * `final`: it is not made to have subclasses.
 */
export class SwiftIdentifier extends IdentifierBase {
  type: SwiftEntityType
  access: SwiftAccess

  constructor({ name, typeName, exported, type }: SwiftIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
    this.access = new SwiftAccess({ exported: this.exported })
  }

  override toString(): string {
    switch (this.type) {
      case 'struct':
        return `${this.access}struct ${this.name}`
      case 'enum':
        return `${this.access}enum ${this.name}`
      case 'class':
        return `${this.access}final class ${this.name}`
      case 'protocol':
        return `${this.access}protocol ${this.name}`
      case 'typealias':
        return `${this.access}typealias ${this.name} = `
      case 'func':
        return `${this.access}func ${this.name}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link SwiftIdentifier}. */
export const isSwiftIdentifier = (identifier: IdentifierBase): identifier is SwiftIdentifier =>
  identifier instanceof SwiftIdentifier
