import { emptyRecord } from '@/helpers/empty.ts'
import { type Maybe, Nothing, nothing } from '@/dsl/Nothing.ts'
import type { OasFlatSchema } from '@/oas/schema/Schema.ts'
import type { OasMediaType } from '../mediaType/MediaType.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasExample } from '../example/Example.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { toContentSchema } from '@/oas/mediaType/toContentSchema.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields } from '@/oas/writtenFlags.ts'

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
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>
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
 * import { OasExample, OasHeader, OasString, Present, nothing } from '@skmtc/core';
 *
 * const authHeader = new OasHeader({
 *   description: new Present('Bearer token for API authentication'),
 *   required: true,
 *   schema: new Present(new OasString({
 *     title: nothing,
 *     description: new Present('JWT bearer token'),
 *     format: nothing,
 *     default: nothing,
 *     pattern: new Present('^Bearer [A-Za-z0-9+/=]+$'),
 *     enums: nothing,
 *     maxLength: nothing,
 *     minLength: nothing,
 *     example: nothing
 *   })),
 *   examples: {
 *     valid: new OasExample({
 *       dataValue: nothing,
 *       serializedValue: nothing,
 *       externalValue: nothing,
 *       summary: new Present('Valid bearer token'),
 *       description: nothing,
 *       value: new Present('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...')
 *     })
 *   }
 * });
 * ```
 */
export class OasHeader {
  oasType: 'header' = 'header'
  /** Brief description of header */
  description: Maybe<string>
  /** Indicates if header is mandatory. Default value is `false` */
  required: boolean
  /** Indicates if header is deprecated and should no longer be used. Default value is false */
  deprecated: boolean
  /** Schema for the header. `nothing` when `content` gives it: read {@link toSchema}. */
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /** Examples of the header */
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>
  /** Content of the header */
  content: Readonly<Record<string, OasMediaType>>
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  constructor(fields: HeaderFields) {
    this.description = fields.description
    this.required = fields.required ?? false
    this.deprecated = fields.deprecated ?? false
    this.schema = fields.schema
    this.examples = fields.examples ?? emptyRecord
    this.content = fields.content ?? emptyRecord
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this[leftOutFlags] = toLeftOutFlags(fields, ['required', 'deprecated'])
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
    if (!Nothing.is(this.schema)) {
      return this.schema.inner
    }

    const contentEntries = Object.values(this.content)

    if (contentEntries.length === 0) {
      throw new Error('Header has neither schema nor content')
    }

    const onlyEntry = contentEntries.length === 1 ? contentEntries[0] : undefined

    const schema = toContentSchema(this.content, mediaType).or(onlyEntry?.schema ?? nothing)

    if (Nothing.is(schema)) {
      throw new Error(
        mediaType === undefined
          ? 'Schema not found for a JSON media type'
          : `Schema not found for media type "${mediaType}"`
      )
    }

    return schema.inner
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
