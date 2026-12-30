import type { IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'
import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { nothing } from '@skmtc/core/Nothing'
import type { CsEntityType } from '@/src/createIdentifier.ts'
import { CsMethodHead, CsVisibility } from '@/src/CsMethodHead.ts'

/**
 * What a C# projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link CsEntityType}.
 */
export type CsIdentifierType = IdentifierType & { type: CsEntityType }

/** Constructor arguments for {@link CsIdentifier}. */
export type CsIdentifierArgs = IdentifierBaseArgs & {
  type: CsEntityType
}

/**
 * C#'s identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `record` | `public sealed record Pet` |
 * | `enum` | `public enum PetStatus` |
 * | `class` | `public sealed partial class PetsService` |
 * | `interface` | `public partial interface IPetsClient` |
 * | `method` | `public Task<Pet> GetPetAsync` |
 *
 * {@link import('@/src/CsDefinition.ts').CsDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * The `typeName` of a method is its return type. With none, the method
 * returns `void`.
 *
 * A class and an interface are `partial`: a hand-written file of the
 * project and a generated one can each declare a part of the type. A
 * record is its data, and has one declaration.
 *
 * An identifier with `exported: false` is `internal`: the project reads
 * it, and code outside the assembly does not.
 */
export class CsIdentifier extends IdentifierBase {
  type: CsEntityType

  constructor({ name, typeName, exported, type }: CsIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
  }

  override toString(): string {
    const visibility = new CsVisibility(this.exported)

    switch (this.type) {
      case 'record':
        return `${visibility} sealed record ${this.name}`
      case 'enum':
        return `${visibility} enum ${this.name}`
      case 'class':
        return `${visibility} sealed partial class ${this.name}`
      case 'interface':
        return `${visibility} partial interface ${this.name}`
      case 'method':
        return `${new CsMethodHead({ identifier: this, returnType: nothing })}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link CsIdentifier}. */
export const isCsIdentifier = (identifier: IdentifierBase): identifier is CsIdentifier =>
  identifier instanceof CsIdentifier
