import { List } from '@skmtc/core/List'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'

/** Arguments for {@link JavaClause}. */
export type JavaClauseArgs = {
  /** The word that starts the clause: `throws`, `implements`, `permits`. */
  keyword: string
  /** The types of the clause: a string, or a `JavaTypeName`, which imports its type. */
  types: (Stringable | Maybe<Stringable>)[]
}

/**
 * A clause of a declaration that lists types, with the space before it:
 * ` throws IOException, InterruptedException`, ` implements Pet`,
 * ` permits Cat, Dog`.
 *
 * With no type it renders nothing. It reads its types when it renders.
 */
export class JavaClause {
  keyword: string
  types: (Stringable | Maybe<Stringable>)[]

  constructor({ keyword, types }: JavaClauseArgs) {
    this.keyword = keyword
    this.types = types
  }

  toString(): string {
    const types = new List(this.types)

    return types.isNothing() ? '' : ` ${this.keyword} ${types}`
  }
}
