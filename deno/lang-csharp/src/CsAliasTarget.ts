import type { Stringable } from '@skmtc/core/dsl'

/**
 * The type that an alias names: what follows the name in
 * `global using PetId = `.
 *
 * ```csharp
 * System.Guid;
 * ```
 *
 * C# reads the target of an alias with no `using` of the file, and it
 * does not read another alias. So the target is a keyword (`string`,
 * `long`) or a name with its namespace
 * ({@link import('@/src/CsQualifiedName.ts').CsQualifiedName}).
 */
export class CsAliasTarget {
  target: Stringable

  constructor(target: Stringable) {
    this.target = target
  }

  toString(): string {
    return `${this.target};`
  }
}
