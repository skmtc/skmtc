import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
export type ExternalDocsFields = {
  url: string
  description?: Maybe<string> | undefined
}

export class OasExternalDocs {
  url: string
  description: Maybe<string>

  constructor(fields: ExternalDocsFields) {
    this.url = fields.url
    this.description = toProse(fields.description)
  }
}
