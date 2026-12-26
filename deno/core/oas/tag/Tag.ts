import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'

export type TagFields = {
  name: string
  description: Maybe<string>
  /** Short summary of the tag (OpenAPI 3.2) */
  summary: Maybe<string>
  /** Name of the tag this tag nests under (OpenAPI 3.2) */
  parent?: string
  /** Kind of tag, e.g. `nav`, `badge` or `audience` (OpenAPI 3.2, open registry) */
  kind?: string
  externalDocs?: OasExternalDocs
  extensionFields?: Record<string, unknown>
}

export class OasTag {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description' | 'summary', Nothing>> = Object.freeze({
    description: nothing,
    summary: nothing
  })

  oasType: 'tag' = 'tag'
  #fields: TagFields & { description: Maybe<string>; summary: Maybe<string> }

  constructor(fields: TagFields) {
    this.#fields = { ...fields, description: fields.description, summary: fields.summary }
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

  get parent(): string | undefined {
    return this.#fields.parent
  }

  get kind(): string | undefined {
    return this.#fields.kind
  }

  get externalDocs(): OasExternalDocs | undefined {
    return this.#fields.externalDocs
  }

  /** Specification Extension fields */
  get extensionFields(): Record<string, unknown> | undefined {
    return this.#fields.extensionFields
  }
}
