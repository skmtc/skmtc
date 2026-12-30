import { IdentifierBase } from '@skmtc/core'
import type { IdentifierBaseArgs, IdentifierType } from '@skmtc/core'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { PyEntityType } from '@/src/createIdentifier.ts'
import { PyAnnotation } from '@/src/PyAnnotation.ts'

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
  /** Only a variable has one: `class Pet: T` is not Python. */
  annotation: Maybe<PyAnnotation>

  constructor({ name, typeName, exported, type }: PyIdentifierArgs) {
    super({ name, typeName, exported })
    this.type = type

    this.annotation = type === 'variable'
      ? this.typeName.map(typeName => new PyAnnotation(typeName))
      : nothing
  }

  override toString(): string {
    return `${pyDeclarationKeywords[this.type]}${this.name}${this.annotation}`
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link PyIdentifier}. */
export const isPyIdentifier = (identifier: IdentifierBase): identifier is PyIdentifier =>
  identifier instanceof PyIdentifier
