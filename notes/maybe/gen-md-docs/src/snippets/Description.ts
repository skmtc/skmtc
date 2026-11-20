import { fromUndefined, Nothing, nothing, SnippetBase, type GenerateContextType, type Maybe } from '@skmtc/core'

type DescriptionArgs = {
  context: GenerateContextType
  /** The description's text, trimmed and not empty. */
  description: string
}

type DescriptionFromArgs = {
  context: GenerateContextType
  /**
   * The text: `nothing` when there is none. A keyword next to a `$ref` is not
   * normalized, so it can be `undefined` or blank too.
   */
  description: Maybe<string> | undefined
}

/** The text, trimmed: `nothing` when it is absent or blank. A YAML block scalar ends in a line break. */
const toText = (description: Maybe<string> | undefined): Maybe<string> => {
  const text = fromUndefined(description)

  return Nothing.is(text) || text.trim() === '' ? nothing : text.trim()
}

/** A description, as its own paragraph. */
export class Description extends SnippetBase {
  description: string

  constructor({ context, description }: DescriptionArgs) {
    super({ context })

    this.description = description
  }

  /** `nothing` when there is no description. */
  static from({ context, description }: DescriptionFromArgs): Description | Nothing {
    const text = toText(description)

    return Nothing.is(text) ? nothing : new Description({ context, description: text })
  }

  override toString(): string {
    return this.description
  }
}

/** A description at the end of a row, after an em dash: `— The pet's name`. */
export class DescriptionClause extends SnippetBase {
  description: string

  constructor({ context, description }: DescriptionArgs) {
    super({ context })

    this.description = description
  }

  /** `nothing` when there is no description. */
  static from({ context, description }: DescriptionFromArgs): DescriptionClause | Nothing {
    const text = toText(description)

    return Nothing.is(text) ? nothing : new DescriptionClause({ context, description: text })
  }

  override toString(): string {
    return `— ${this.description}`
  }
}
