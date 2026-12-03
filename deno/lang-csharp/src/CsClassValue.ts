import type { Stringable } from '@skmtc/core/Stringable'
import { CsBlock } from '@/src/CsBlock.ts'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/** Constructor arguments for {@link CsClassValue}. */
export type CsClassValueArgs = {
  /** The parameters of the primary constructor. Each is a field that every member reads. */
  parameters: CsListItem<Stringable>[]
  /** The members of the class: the `definitions` of its Index. */
  members: CsListItem<Stringable>[]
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
  parameters: CsList
  body: CsBlock

  constructor({ parameters, members }: CsClassValueArgs) {
    this.parameters = CsList.toArguments(parameters)
    this.body = new CsBlock(members)
  }

  toString(): string {
    return `(${this.parameters})
${this.body}`
  }
}
