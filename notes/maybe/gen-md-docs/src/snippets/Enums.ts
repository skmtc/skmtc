import { List, Nothing, nothing, SnippetBase, type GenerateContextType, type Maybe } from '@skmtc/core'
import { InlineCode } from './InlineCode.ts'

type EnumsArgs = {
  context: GenerateContextType
  /** At least one value. */
  values: List<InlineCode>
}

type EnumsFromArgs = {
  context: GenerateContextType
  /** The schema's `enums`: `nothing` when it lists none. */
  enums: Maybe<readonly unknown[]>
}

/** A schema's allowed values, as inline code: ``(`active`, `inactive`)``. */
export class Enums extends SnippetBase {
  values: List<InlineCode>

  constructor({ context, values }: EnumsArgs) {
    super({ context })

    this.values = values
  }

  /** `nothing` when the schema lists no values. */
  static from({ context, enums }: EnumsFromArgs): Enums | Nothing {
    const values = new List(Nothing.is(enums) ? [] : enums.map(value => new InlineCode({ context, value: String(value) })))

    return values.isNothing() ? nothing : new Enums({ context, values })
  }

  override toString(): string {
    return `(${this.values})`
  }
}
