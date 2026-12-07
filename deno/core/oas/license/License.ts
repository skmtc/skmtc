import { emptyRecord } from '@/helpers/empty.ts'
export type LicenseFields = {
  name?: string
  url?: string
  extensionFields?: Readonly<Record<string, unknown>>
}

export class OasLicense {
  oasType = 'license' as const
  name: string | undefined
  url: string | undefined
  extensionFields: Readonly<Record<string, unknown>>
  constructor(fields: LicenseFields = {}) {
    this.name = fields.name
    this.url = fields.url
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }
}
