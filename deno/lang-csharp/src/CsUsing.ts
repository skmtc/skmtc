import { CsList } from '@/src/CsList.ts'

/** Constructor arguments for {@link CsUsings}. */
export type CsUsingsArgs = {
  /** The namespaces that the file imports. The set can grow until the file renders. */
  namespaces: Set<string>
  /** The namespace of the file itself, which needs no `using`. */
  own: string
}

/**
 * The `using` lines of a file, with a blank line after them:
 *
 * ```csharp
 * using System;
 * using System.Text.Json.Serialization;
 *
 * ```
 *
 * The lines are sorted, so the bytes do not depend on the order of
 * registration. `System` and its namespaces come first, as
 * `dotnet format` writes them. A file with no import renders nothing.
 */
export class CsUsings {
  namespaces: Set<string>
  own: string

  constructor({ namespaces, own }: CsUsingsArgs) {
    this.namespaces = namespaces
    this.own = own
  }

  toString(): string {
    const lines = CsList.toLines(
      Array.from(this.namespaces, namespace => new CsUsing(namespace))
        .filter(using => using.namespace !== this.own)
        .toSorted((first, second) => first.compare(second))
    )

    return lines.values.length === 0
      ? ''
      : `${lines}

`
  }
}

/** One `using` line: `using System.Text.Json;`. */
export class CsUsing {
  namespace: string
  /**
   * Where the line stands among the others: `System` and its namespaces
   * first, then every other one, each group by its parts. So
   * `System.Text.Json` is above `System.Text.Json.Serialization`.
   */
  order: string

  constructor(namespace: string) {
    const group = namespace === 'System' || namespace.startsWith('System.') ? '0' : '1'

    this.namespace = namespace
    // A space sorts below every character of a name, so a namespace is above its children.
    this.order = `${group} ${namespace.replaceAll('.', ' ')}`
  }

  compare(other: CsUsing): number {
    return Number(this.order > other.order) - Number(this.order < other.order)
  }

  toString(): string {
    return `using ${this.namespace};`
  }
}
