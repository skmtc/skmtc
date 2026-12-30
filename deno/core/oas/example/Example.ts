import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasRef } from '../ref/Ref.ts'

/**
 * Constructor fields for {@link OasExample}.
 */
export type ExampleFields = {
  /** Short summary of the example */
  summary: Maybe<string>
  /** Longer description of the example */
  description: Maybe<string>
  /** The example value — absent when the example is given as an `externalValue` */
  value: Maybe<unknown>
  /** The example as data that is valid against its schema (OpenAPI 3.2) */
  dataValue: Maybe<unknown>
  /** The example in its serialized form (OpenAPI 3.2) */
  serializedValue: Maybe<string>
  /** The external value of the example */
  externalValue: Maybe<string>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * The key of a singular `example` in the `examples` map of a parameter, a
 * header or a media type. Any other key is the name the document gives the
 * example.
 */
export const SINGULAR_EXAMPLE_KEY = '_default'

/**
 * An example of a parameter, a header or a media type. The `example` of a
 * schema is a plain value, not an `OasExample`.
 *
 * The example is in `value`, or `externalValue` has its URL, which core does
 * not read. In OpenAPI 3.2, it can also be in `dataValue`, or in its serialized
 * form in `serializedValue`. Each of the four is `nothing` when the document
 * leaves it out. An example of `null` is a present `null`.
 */
export class OasExample {
  /** Static identifier property for OasExample */
  oasType: 'example' = 'example'
  /** @internal */
  summary: Maybe<string>
  description: Maybe<string>
  value: Maybe<unknown>
  dataValue: Maybe<unknown>
  serializedValue: Maybe<string>
  externalValue: Maybe<string>
  extensionFields: Readonly<Record<string, unknown>>

  constructor(fields: ExampleFields) {
    this.summary = fields.summary
    this.description = fields.description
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
}
