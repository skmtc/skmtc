import type { IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'
import { IdentifierBase } from '@skmtc/core/IdentifierBase'
import type { IdentifierType } from '@skmtc/core/IdentifierType'
import { Maybe, nothing } from '@skmtc/core/Nothing'
import type { PhpEntityType } from '@/src/createIdentifier.ts'

/**
 * What a PHP projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link PhpEntityType}.
 * `typeName` holds the modifiers of a class (`'final readonly'`) or of a
 * method (`'public'`).
 */
export type PhpIdentifierType = IdentifierType & { type: PhpEntityType }

/** Constructor arguments for {@link PhpIdentifier}. */
export type PhpIdentifierArgs = IdentifierBaseArgs & {
  type: PhpEntityType
}

/** The modifiers of a class or of a method, with a space after the last: `final readonly `. */
class PhpHeadModifiers {
  modifiers: string

  constructor(modifiers: string) {
    this.modifiers = modifiers
  }

  toString(): string {
    return `${this.modifiers} `
  }
}

/**
 * PHP's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `class` | `final readonly class Order` |
 * | `interface` | `interface HasId` |
 * | `enum` | `enum OrderStatus` |
 * | `trait` | `trait ReadsJson` |
 * | `method` | `public function getPet` |
 *
 * {@link import('@/src/PhpDefinition.ts').PhpDefinition} puts the value
 * after it. To write the name into generated code, read `.name`.
 *
 * `typeName` holds the modifiers of a `class` (`final readonly`) and of a
 * `method` (`public`), as the head writes them. No other kind reads it.
 *
 * A `method` is a member of a class: only an Index holds one
 * ({@link import('@/src/toPhpIndexBase.ts').toPhpIndexBase}).
 *
 * PHP has no class that is private to its file, so `exported` renders
 * nothing.
 */
export class PhpIdentifier extends IdentifierBase {
  type: PhpEntityType
  /** `nothing` for a declaration with no modifier. */
  modifiers: Maybe<PhpHeadModifiers>

  constructor({ name, typeName, exported, type }: PhpIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type

    this.modifiers = this.typeName
      .map((modifiers) => modifiers === '' ? nothing : new PhpHeadModifiers(modifiers))
  }

  override toString(): string {
    switch (this.type) {
      case 'class':
        return `${this.modifiers}class ${this.name}`
      case 'interface':
        return `interface ${this.name}`
      case 'enum':
        return `enum ${this.name}`
      case 'trait':
        return `trait ${this.name}`
      case 'method':
        return `${this.modifiers}function ${this.name}`
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link PhpIdentifier}. */
export const isPhpIdentifier = (identifier: IdentifierBase): identifier is PhpIdentifier =>
  identifier instanceof PhpIdentifier
