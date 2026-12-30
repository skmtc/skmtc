import type { Maybe } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
export type LicenseFields = {
  name: Maybe<string>
  url: Maybe<string>
  extensionFields?: Readonly<Record<string, unknown>>
}

export class OasLicense {
  oasType = 'license' as const
  name: Maybe<string>
  url: Maybe<string>
  extensionFields: Readonly<Record<string, unknown>>
  constructor(fields: LicenseFields) {
    this.name = fields.name
    this.url = fields.url
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }
}
