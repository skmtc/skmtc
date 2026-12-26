import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasExample } from '../example/Example.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { toContentSchema } from '@/oas/mediaType/toContentSchema.ts'

/**
 * Constructor fields for {@link OasHeader}.
 */
export type HeaderFields = {
  /** A brief description of the header */
  description: Maybe<string>
  /** Whether the header is required */
  required?: boolean
  /** Whether the header is deprecated */
  deprecated?: boolean
  /** Schema defining the header's data type */
  schema?: OasFlatSchema | OasRef<'schema'>
  /** Example values for the header */
  examples?: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Content definitions for complex header values */
  content?: Readonly<Record<string, OasMediaType>>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Header Object in the OpenAPI Specification.
 *
 * The `OasHeader` class encapsulates the definition of a single HTTP header that
 * can be sent with responses or expected in requests. Headers provide additional
 * metadata about the HTTP message and can include authentication tokens, content
 * information, pagination data, rate limiting details, and more.
 *
 * This class provides comprehensive support for header definitions with typed
 * values, validation schemas, examples, and documentation.
 *
 * @example Basic authentication header
 * ```typescript
 * import { OasHeader, OasString, Present } from '@skmtc/core';
 *
 * const authHeader = new OasHeader({
 *   ...OasHeader.filler,
 *   description: new Present('Bearer token for API authentication'),
 *   required: true,
 *   schema: new OasString({
 *     ...OasString.filler,
 *     pattern: new Present('^Bearer [A-Za-z0-9+/=]+$'),
 *     description: new Present('JWT bearer token')
 *   }),
 *   examples: {
 *     valid: new OasExample({
 *       ...OasExample.filler,
 *       summary: new Present('Valid bearer token'),
 *       value: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
 *     })
 *   }
 * });
 * ```
 */
export class OasHeader {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description', Nothing>> = Object.freeze({
    description: nothing
  })

  oasType: 'header' = 'header'
  /** Brief description of header */
  description: Maybe<string>
  /** Indicates if header is mandatory. Default value is `false` */
  required: boolean | undefined
  /** Indicates if header is deprecated and should no longer be used. Default value is false */
  deprecated: boolean | undefined
  /** Schema for the header */
  schema: OasFlatSchema | OasRef<'schema'> | undefined
  /** Examples of the header */
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Content of the header */
  content: Readonly<Record<string, OasMediaType>>
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>

  constructor(fields: HeaderFields) {
    this.description = fields.description
    this.required = fields.required
    this.deprecated = fields.deprecated
    this.schema = fields.schema
    this.examples = fields.examples ?? emptyRecord
    this.content = fields.content ?? emptyRecord
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  /** Returns true if object is a reference */
  isRef(): this is OasRef<'header'> {
    return false
  }

  /** Always `false`: `readOnly` is a schema keyword. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: `writeOnly` is a schema keyword. */
  isWriteOnly(): boolean {
    return false
  }

  /** Returns itself */
  resolve(): OasHeader {
    return this
  }

  resolveOnce(): OasHeader {
    return this
  }

  /** Returns schema for the header. Either, `schema` property if
   * defined or value matching `mediaType` from `content` property. When
   * `content` has exactly one entry (the spec requires one), its schema is
   * used whatever the media type, as in `OasParameter.toSchema`.
   *
   * @param mediaType - Optional media type to get schema for, an exact lookup. Omitted: the JSON media type (`application/json`, else the first JSON-like type, else `*\/*`).
   */
  toSchema(mediaType?: string): OasFlatSchema | OasRef<'schema'> {
    if (this.schema) {
      return this.schema
    }

    const contentEntries = Object.values(this.content)

    if (contentEntries.length === 0) {
      throw new Error('Header has neither schema nor content')
    }

    const onlyEntry = contentEntries.length === 1 ? contentEntries[0] : undefined

    const schema = toContentSchema(this.content, mediaType) ?? onlyEntry?.schema

    if (!schema) {
      throw new Error(
        mediaType === undefined
          ? 'Schema not found for a JSON media type'
          : `Schema not found for media type "${mediaType}"`
      )
    }

    return schema
  }
}
