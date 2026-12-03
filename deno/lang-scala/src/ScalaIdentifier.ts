import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import type { ScalaEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Scala projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link ScalaEntityType}.
 */
export type ScalaIdentifierType = IdentifierType & { type: ScalaEntityType }

/** Constructor arguments for {@link ScalaIdentifier}. */
export type ScalaIdentifierArgs = {
  name: string
  type: ScalaEntityType
  /** Whether other files can read the name. Defaults to `true`. */
  exported?: boolean
}

/**
 * Scala's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `caseClass` | `final case class Pet` |
 * | `enum` | `enum PetStatus` |
 * | `type` | `type Tags = ` |
 * | `class` | `final class PetsService` |
 * | `trait` | `trait Services` |
 * | `def` | `def getApiPets` |
 *
 * {@link import('@/src/ScalaDefinition.ts').ScalaDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * A name is public unless it says otherwise, so an identifier that is not
 * exported starts with `private`.
 */
export class ScalaIdentifier extends IdentifierBase {
  type: ScalaEntityType

  constructor({ name, exported, type }: ScalaIdentifierArgs) {
    super({ name, exported })
    this.type = type
  }

  override toString(): string {
    const visibility = this.exported ? '' : 'private '

    switch (this.type) {
      case 'caseClass':
        return `${visibility}final case class ${this.name}`
      case 'enum':
        return `${visibility}enum ${this.name}`
      case 'type':
        return `${visibility}type ${this.name} = `
      case 'class':
        return `${visibility}final class ${this.name}`
      case 'trait':
        return `${visibility}trait ${this.name}`
      case 'def':
        return `${visibility}def ${this.name}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link ScalaIdentifier}. */
export const isScalaIdentifier = (identifier: IdentifierBase): identifier is ScalaIdentifier =>
  identifier instanceof ScalaIdentifier
