import { Nothing, nothing, SnippetBase, type GenerateContextType, type OasExternalDocs } from '@skmtc/core'

type ExternalDocsArgs = {
  context: GenerateContextType
  externalDocs: OasExternalDocs
  label?: string
}

type ExternalDocsFromArgs = Omit<ExternalDocsArgs, 'externalDocs'> & {
  /** `undefined` when the object has no `externalDocs`. */
  externalDocs: OasExternalDocs | undefined
}

/**
 * A link to external documentation — the Markdown counterpart of the docs
 * viewer's `ExternalDocs`: `**See also:** [Pet docs](https://example.com/pets)`.
 * The link text is the description, else the URL.
 */
export class ExternalDocs extends SnippetBase {
  label: string
  text: string
  url: string

  constructor({ context, externalDocs, label = 'See also' }: ExternalDocsArgs) {
    super({ context })

    this.label = label
    this.text = Nothing.is(externalDocs.description) ? externalDocs.url : externalDocs.description
    this.url = externalDocs.url
  }

  /** `nothing` when there is no `externalDocs`. */
  static from({ context, externalDocs, label }: ExternalDocsFromArgs): ExternalDocs | Nothing {
    return externalDocs === undefined ? nothing : new ExternalDocs({ context, externalDocs, label })
  }

  override toString(): string {
    return `**${this.label}:** [${this.text}](${this.url})`
  }
}
