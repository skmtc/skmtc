import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { CsIdentifier } from '@/src/CsIdentifier.ts'

/** Constructor arguments for {@link CsMethodHead}. */
export type CsMethodHeadArgs = {
  identifier: CsIdentifier
  /** The type that the method returns. With none, it is the `typeName` of the identifier, or `void`. */
  returnType: Maybe<Stringable>
}

/**
 * The head of a method, up to its parameters:
 * `public Task<Pet> GetPetAsync`.
 *
 * C# writes the return type before the name. A return type that is a
 * producer (the type of a response) comes from the value of the
 * definition: see {@link import('@/src/CsDefinition.ts').CsDeclared}.
 */
export class CsMethodHead {
  visibility: CsVisibility
  returnType: Stringable
  name: string

  constructor({ identifier, returnType }: CsMethodHeadArgs) {
    this.visibility = new CsVisibility(identifier.exported)
    this.returnType = returnType.or(identifier.typeName).valueOr('void')
    this.name = identifier.name
  }

  toString(): string {
    return `${this.visibility} ${this.returnType} ${this.name}`
  }
}

/**
 * Who reads a declaration: `public` for every assembly, `internal` for
 * the project only.
 */
export class CsVisibility {
  exported: boolean

  constructor(exported: boolean) {
    this.exported = exported
  }

  toString(): string {
    return this.exported ? 'public' : 'internal'
  }
}
