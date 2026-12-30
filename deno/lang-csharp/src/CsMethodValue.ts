import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsBlock } from '@/src/CsBlock.ts'

/** Constructor arguments for {@link CsMethodValue}. */
export type CsMethodValueArgs = {
  parameters: (Stringable | Maybe<Stringable>)[]
  /** The statements of the body, with a blank line between them. */
  statements: (Stringable | Maybe<Stringable>)[]
}

/**
 * What follows the name of a method: its parameters and its body.
 *
 * ```csharp
 * (long petId, CancellationToken cancellationToken = default)
 * {
 *     var request = new ApiRequest(HttpMethod.Get, "/pets/{petId}");
 *
 *     return client.SendAsync<Pet>(request, cancellationToken);
 * }
 * ```
 *
 * It is the value of a `method` definition.
 */
export class CsMethodValue {
  parameters: List
  body: CsBlock

  constructor({ parameters, statements }: CsMethodValueArgs) {
    this.parameters = new List(parameters)
    this.body = new CsBlock(statements)
  }

  toString(): string {
    return `(${this.parameters})
${this.body}`
  }
}
