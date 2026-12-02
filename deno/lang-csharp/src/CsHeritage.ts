import type { Stringable } from '@skmtc/core/dsl'
import { CsList, type CsListItem } from '@/src/CsList.ts'

/**
 * A class that is its base class and no more: what follows the name in
 * `public sealed partial class Tags`.
 *
 * ```csharp
 *  : List<string>;
 * ```
 *
 * C# has no second name for a type that other assemblies can read. A
 * class that extends a list or a dictionary is a type of its own, and
 * `System.Text.Json` reads and writes it as its base.
 */
export class CsHeritage {
  bases: CsList

  constructor(bases: CsListItem<Stringable>[]) {
    this.bases = CsList.toArguments(bases)
  }

  toString(): string {
    return ` : ${this.bases};`
  }
}
