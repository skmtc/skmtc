import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { Maybe } from '@skmtc/core/Nothing'
import type { RubyEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Ruby projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link RubyEntityType}.
 */
export type RubyIdentifierType = IdentifierType & { type: RubyEntityType }

/** Constructor arguments for {@link RubyIdentifier}. */
export type RubyIdentifierArgs = {
  name: string
  typeName?: string
  exported?: boolean
  type: RubyEntityType
}

/** The class that a class is made from: the ` < Error` of `class NotFound < Error`. */
export class RubySuperclass {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return ` < ${this.name}`
  }
}

/**
 * Ruby's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `constant` | `Pet = ` |
 * | `class` | `class Client`, or `class NotFound < Error` |
 * | `module` | `module PetStatus` |
 * | `method` | `def list_pets` |
 *
 * {@link import('@/src/RubyDefinition.ts').RubyDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * `typeName` is the superclass of a `class`. No other kind reads it.
 *
 * Ruby has no keyword that exports a name: every constant of a module
 * can be read from outside it. So `exported` renders nothing.
 */
export class RubyIdentifier extends IdentifierBase {
  type: RubyEntityType
  superclass: Maybe<RubySuperclass>

  constructor({ name, typeName, exported, type }: RubyIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
    this.superclass = this.typeName.map(name => new RubySuperclass(name))
  }

  override toString(): string {
    switch (this.type) {
      case 'constant':
        return `${this.name} = `
      case 'class':
        return `class ${this.name}${this.superclass}`
      case 'module':
        return `module ${this.name}`
      case 'method':
        return `def ${this.name}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link RubyIdentifier}. */
export const isRubyIdentifier = (identifier: IdentifierBase): identifier is RubyIdentifier =>
  identifier instanceof RubyIdentifier
