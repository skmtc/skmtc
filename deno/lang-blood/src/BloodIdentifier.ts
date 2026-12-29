import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import type { BloodEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Blood projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link BloodEntityType}.
 */
export type BloodIdentifierType = IdentifierType & { type: BloodEntityType }

/** Constructor arguments for {@link BloodIdentifier}. */
export type BloodIdentifierArgs = IdentifierBaseArgs & {
  type: BloodEntityType
}

/**
 * Blood's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts (`pub struct Cake `).
 * {@link import('@/src/BloodDefinition.ts').BloodDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 */
export class BloodIdentifier extends IdentifierBase {
  type: BloodEntityType

  constructor({ name, typeName, exported, type }: BloodIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
  }

  /** Two types can each implement one trait, so an `impl` is keyed with its type. */
  override declarationKey(): string {
    return this.type === 'impl' ? `${this.name} for ${this.typeName}` : this.name
  }

  override toString(): string {
    switch (this.type) {
      case 'struct':
      case 'enum':
      case 'service':
        return `pub ${this.type} ${this.name} `
      case 'fn':
        return `fn ${this.name}`
      case 'impl':
        return `impl ${this.name} for ${this.typeName} `
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link BloodIdentifier}. */
export const isBloodIdentifier = (identifier: IdentifierBase): identifier is BloodIdentifier =>
  identifier instanceof BloodIdentifier
