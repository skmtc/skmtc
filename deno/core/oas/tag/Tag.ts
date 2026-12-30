import type { Maybe } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'

export type TagFields = {
  name: string
  description: Maybe<string>
  /** Short summary of the tag (OpenAPI 3.2) */
  summary: Maybe<string>
  /** Name of the tag this tag nests under (OpenAPI 3.2) */
  parent: Maybe<string>
  /** Kind of tag, e.g. `nav`, `badge` or `audience` (OpenAPI 3.2, open registry) */
  kind: Maybe<string>
  externalDocs: Maybe<OasExternalDocs>
  extensionFields?: Readonly<Record<string, unknown>>
}

export class OasTag {
  oasType: 'tag' = 'tag'
  #fields: TagFields

  constructor(fields: TagFields) {
    this.#fields = { ...fields }
  }

  get name(): string {
    return this.#fields.name
  }

  get description(): Maybe<string> {
    return this.#fields.description
  }

  get summary(): Maybe<string> {
    return this.#fields.summary
  }

  /** Name of the tag this tag nests under (OpenAPI 3.2), or `nothing` */
  get parent(): Maybe<string> {
    return this.#fields.parent
  }

  /** Kind of tag (OpenAPI 3.2), or `nothing` */
  get kind(): Maybe<string> {
    return this.#fields.kind
  }

  /** External documentation for the tag, or `nothing` */
  get externalDocs(): Maybe<OasExternalDocs> {
    return this.#fields.externalDocs
  }

  /** Specification Extension fields, empty when there are none */
  get extensionFields(): Readonly<Record<string, unknown>> {
    return this.#fields.extensionFields ?? emptyRecord
  }
}
