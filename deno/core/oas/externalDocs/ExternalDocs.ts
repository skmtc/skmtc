import type { Maybe } from '@/dsl/Nothing.ts'
export type ExternalDocsFields = {
  url: string
  description: Maybe<string>
}

export class OasExternalDocs {
  url: string
  description: Maybe<string>

  constructor(fields: ExternalDocsFields) {
    this.url = fields.url
    this.description = fields.description
  }
}
