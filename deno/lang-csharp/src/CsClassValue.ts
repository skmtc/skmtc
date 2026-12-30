import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsBlock } from '@/src/CsBlock.ts'

/** Constructor arguments for {@link CsClassValue}. */
export type CsClassValueArgs = {
  /** The parameters of the primary constructor. Each is a field that every member reads. */
  parameters: (Stringable | Maybe<Stringable>)[]
  /** The members of the class: the `definitions` of its Index. */
  members: (Stringable | Maybe<Stringable>)[]
}

/**
 * What a class with a primary constructor renders after its name: the
 * parameters of the constructor, and the members.
 *
 * ```csharp
 * (ApiClient client)
 * {
 *     public Task<Pet> GetPetAsync(…) { … }
 * }
 * ```
 *
 * It is the value of a `class` definition that is an Index. It reads
 * `members` when it renders, so give it the array of the Index itself:
 * the members arrive after the constructor.
 */
export class CsClassValue {
  parameters: List
  body: CsBlock

  constructor({ parameters, members }: CsClassValueArgs) {
    this.parameters = new List(parameters)
    this.body = new CsBlock(members)
  }

  toString(): string {
    return `(${this.parameters})
${this.body}`
  }
}
