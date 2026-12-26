import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
export type ExternalDocsFields = {
  url: string
  description: Maybe<string>
}

export class OasExternalDocs {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description', Nothing>> = Object.freeze({
    description: nothing
  })

  url: string
  description: Maybe<string>

  constructor(fields: ExternalDocsFields) {
    this.url = fields.url
    this.description = fields.description
  }
}
