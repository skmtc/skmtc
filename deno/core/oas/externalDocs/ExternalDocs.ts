import { nothing } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
export type ExternalDocsFields = {
  url: string
  description: Maybe<string>
}

export class OasExternalDocs {
  /** Every `Maybe` input as `nothing`: the inputs when the document leaves them all out. */
  static readonly leftOut = Object.freeze({
    description: nothing
  })

  url: string
  description: Maybe<string>

  constructor(fields: ExternalDocsFields) {
    this.url = fields.url
    this.description = fields.description
  }
}
