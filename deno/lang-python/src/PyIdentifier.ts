import { IdentifierBase } from '@skmtc/core'
import type { IdentifierBaseArgs, IdentifierType } from '@skmtc/core'
import type { PyEntityType } from '@/src/createIdentifier.ts'

/**
 * What a Python projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link PyEntityType}.
 */
export type PyIdentifierType = IdentifierType & { type: PyEntityType }

/** Constructor arguments for {@link PyIdentifier}. */
export type PyIdentifierArgs = IdentifierBaseArgs & {
  type: PyEntityType
}

/**
 * The keyword that each kind of declaration starts with. `satisfies` makes
 * the map cover every {@link PyEntityType} at compile time.
 */
const pyDeclarationKeywords = {
  'class': 'class ',
  'type-alias': 'type ',
  'variable': '',
  'def': 'def ',
  'async-def': 'async def '
} as const satisfies Record<PyEntityType, string>

/**
 * Python's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration: `class Pet`, `type PetStatus`,
 * `def list`, `async def list`, `timeout: float`.
 * {@link import('@/src/PyDefinition.ts').PyDefinition} puts the value after it.
 * To write the name into generated code, read `.name`.
 *
 * Python has no keyword for visibility: a name is private by the
 * convention of a leading underscore, which is part of the name. So
 * `exported` renders nothing.
 */
export class PyIdentifier extends IdentifierBase {
  type: PyEntityType

  constructor({ name, typeName, exported, type }: PyIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type
  }

  override toString(): string {
    // Only a variable has an annotation after its name: `class Pet: T` is not Python.
    const annotation =
      this.type === 'variable' && this.typeName !== undefined ? `: ${this.typeName}` : ''

    return `${pyDeclarationKeywords[this.type]}${this.name}${annotation}`
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link PyIdentifier}. */
export const isPyIdentifier = (identifier: IdentifierBase): identifier is PyIdentifier =>
  identifier instanceof PyIdentifier
