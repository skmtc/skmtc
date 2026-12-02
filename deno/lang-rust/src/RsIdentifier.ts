import type { IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'
import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import type { RsEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Rust projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link RsEntityType}.
 */
export type RsIdentifierType = IdentifierType & { type: RsEntityType }

/** Constructor arguments for {@link RsIdentifier}. */
export type RsIdentifierArgs = IdentifierBaseArgs & {
  type: RsEntityType
}

/**
 * Rust's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `struct` | `pub struct Pet ` |
 * | `enum` | `pub enum Status ` |
 * | `type` | `pub type Tags = ` |
 * | `const` | `pub const LIMIT: u32 = ` |
 * | `fn` | `pub fn list_pets` |
 * | `asyncFn` | `pub async fn list_pets` |
 *
 * {@link import('@/src/RsDefinition.ts').RsDefinition} puts the value after
 * it. To write the name into generated code, read `.name`.
 *
 * `exported` is Rust's `pub`: a name that is not exported is private to
 * its module. `typeName` is the type of a `const`, and no other kind
 * reads it.
 */
export class RsIdentifier extends IdentifierBase {
  type: RsEntityType

  constructor({ name, typeName, exported, type }: RsIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type

    if (type === 'const' && typeName === undefined) {
      throw new Error(
        `The constant '${name}' has no type. Return the type of the constant as 'typeName' ` +
          `from toIdentifierType: { type: 'const', typeName: 'u32' }.`
      )
    }
  }

  override toString(): string {
    const visibility = this.exported ? 'pub ' : ''

    switch (this.type) {
      case 'struct':
        return `${visibility}struct ${this.name} `
      case 'enum':
        return `${visibility}enum ${this.name} `
      case 'type':
        return `${visibility}type ${this.name} = `
      case 'const':
        return `${visibility}const ${this.name}: ${this.typeName} = `
      case 'fn':
        return `${visibility}fn ${this.name}`
      case 'asyncFn':
        return `${visibility}async fn ${this.name}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link RsIdentifier}. */
export const isRsIdentifier = (identifier: IdentifierBase): identifier is RsIdentifier =>
  identifier instanceof RsIdentifier
