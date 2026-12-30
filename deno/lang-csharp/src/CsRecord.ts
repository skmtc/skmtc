import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { CsBlock } from '@/src/CsBlock.ts'

/**
 * The body of a record or a class: what follows the name in
 * `public sealed partial record Pet`.
 *
 * ```csharp
 * {
 *     [JsonPropertyName("id")]
 *     public required long Id { get; init; }
 *
 *     [JsonPropertyName("name")]
 *     public string? Name { get; init; }
 * }
 * ```
 *
 * The brace is on a line of its own, as `dotnet format` writes it.
 */
export class CsRecord {
  body: CsBlock

  constructor(members: (Stringable | Maybe<Stringable>)[]) {
    this.body = new CsBlock(members)
  }

  toString(): string {
    return `
${this.body}`
  }
}
