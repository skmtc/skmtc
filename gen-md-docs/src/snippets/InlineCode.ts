import { Nothing, nothing, SnippetBase, type GenerateContextType, type Maybe } from '@skmtc/core'

type InlineCodeArgs = {
  context: GenerateContextType
  value: string
}

type InlineCodeFromArgs = {
  context: GenerateContextType
  /** `nothing` when there is no value. */
  value: Maybe<string>
}

/** A value as Markdown inline code, e.g. `` `active` ``. */
export class InlineCode extends SnippetBase {
  value: string

  constructor({ context, value }: InlineCodeArgs) {
    super({ context })

    this.value = value
  }

  /** `nothing` when there is no value. */
  static from({ context, value }: InlineCodeFromArgs): InlineCode | Nothing {
    return Nothing.is(value) ? nothing : new InlineCode({ context, value })
  }

  override toString(): string {
    return `\`${this.value}\``
  }
}
