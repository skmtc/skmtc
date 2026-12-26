import { nothing, type Nothing } from '@/dsl/Nothing.ts'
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
 * form in `serializedValue`.
 */
export class OasExample {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'summary' | 'description', Nothing>> = Object.freeze({
    summary: nothing,
    description: nothing
  })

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
