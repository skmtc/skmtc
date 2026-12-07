import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { ToJsonSchemaOptions } from '../schema/Schema.ts'
import type { OpenAPIV3 } from 'openapi-types'

/**
 * Constructor fields for {@link OasExample}.
 */
export type ExampleFields = {
  /** Short summary of the example */
  summary?: Maybe<string> | undefined
  /** Longer description of the example */
  description?: Maybe<string> | undefined
  /** The example value — absent when the example is given as an `externalValue` */
  value?: unknown
  /** The example as data that is valid against its schema (OpenAPI 3.2) */
  dataValue?: unknown
  /** The example in its serialized form (OpenAPI 3.2) */
  serializedValue?: string
  /** The external value of the example */
  externalValue?: string
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * An example of a parameter, a header or a media type. The `example` of a
 * schema is a plain value, not an `OasExample`.
 *
 * The example is in `value`, or `externalValue` has its URL, which core does
 * not read. In OpenAPI 3.2, it can also be in `dataValue`, or in its serialized
 * form in `serializedValue`.
 */
export class OasExample {
  /** Static identifier property for OasExample */
  oasType: 'example' = 'example'
  /** @internal */
  summary: Maybe<string>
  description: Maybe<string>
  value?: unknown
  dataValue?: unknown
  serializedValue?: string
  externalValue?: string
  extensionFields: Readonly<Record<string, unknown>>

  constructor(fields: ExampleFields) {
    this.summary = toProse(fields.summary)
    this.description = toProse(fields.description)
    this.value = fields.value
    this.dataValue = fields.dataValue
    this.serializedValue = fields.serializedValue
    this.externalValue = fields.externalValue
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  /** Returns true if object is a reference */
  isRef(): this is OasRef<'example'> {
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
  resolve(): OasExample {
    return this
  }

  resolveOnce(): OasExample {
    return this
  }

  toJsonSchema(
    _options: ToJsonSchemaOptions
  ): OpenAPIV3.ExampleObject & { dataValue?: unknown; serializedValue?: string } {
    return {
      summary: omitNothing(this.summary),
      description: omitNothing(this.description),
      value: this.value,
      ...(this.dataValue !== undefined ? { dataValue: this.dataValue } : {}),
      ...(this.serializedValue !== undefined ? { serializedValue: this.serializedValue } : {}),
      // Without this an `externalValue`-only example round-trips to an Example
      // Object holding neither an inline value nor a pointer to one.
      externalValue: this.externalValue
    }
  }
}
