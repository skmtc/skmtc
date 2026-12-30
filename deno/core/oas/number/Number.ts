import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toFittingValue, toSiteExamples, toSiblingAnnotations, toSiblingEnums, toSiblingValue, isNumberValue, isNumberFormat, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields, toWrittenFlag } from '@/oas/writtenFlags.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasNumber}.
 *
 * @template Nullable - Whether the number can be null (affects type unions)
 */
export type NumberFields<Nullable extends boolean | undefined> = {
  /** A short summary of the number schema */
  title: Maybe<string>
  /** A description of the number schema */
  description: Maybe<string>
  /** Whether the number value can be null */
  nullable?: Nullable
  /** Default value for the number (null allowed if Nullable is true) */
  default: Maybe<Nullable extends true ? number | null : number>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the number (null allowed if Nullable is true) */
  example: Maybe<Nullable extends true ? number | null : number>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Array of valid enum values for the number (null allowed if Nullable is true) */
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>
  /** The format of the number (float or double precision) */
  format: Maybe<'float' | 'double'>
  /** Value must be a multiple of this number */
  multipleOf: Maybe<number>
  /** Maximum value allowed (inclusive by default) */
  maximum: Maybe<number>
  /** Whether the maximum value is exclusive */
  exclusiveMaximum?: boolean
  /** Minimum value allowed (inclusive by default) */
  minimum: Maybe<number>
  /** Whether the minimum value is exclusive */
  exclusiveMinimum?: boolean
  /** Whether the number is read-only */
  readOnly?: boolean
  /** Whether the number is write-only */
  writeOnly?: boolean
  /** Whether the number is deprecated */
  deprecated?: boolean
}

/**
 * A number schema: the {@link OasSchema} whose `type` is `'number'`. A schema
 * of `type: integer` is an {@link OasInteger}.
 *
 * - The parser keeps only the formats `float` and `double`. For another one,
 *   such as `decimal`, `format` is `undefined`.
 * - In each OpenAPI version, an exclusive limit is in `maximum` or `minimum`,
 *   and `exclusiveMaximum` or `exclusiveMinimum` is `true`.
 */
export class OasNumber<Nullable extends boolean | undefined = boolean | undefined> extends OasBase {
  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'number' useful for type narrowing and tagged unions.
   */
  type = 'number' as const
  /**
   * A short summary of the number.
   */
  title: Maybe<string>
  /**
   * The default value of the number.
   */
  default: Maybe<Nullable extends true ? number | null : number>
  /**
   * A description of the number.
   */
  description: Maybe<string>
  /**
   * Indicates whether value can be null.
   */
  nullable: NonNullable<Nullable> | false
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the number.
   */
  example: Maybe<Nullable extends true ? number | null : number>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /**
   * An array of allowed values for the number.
   */
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>
  /**
   * The format of the number.
   */
  format: Maybe<'float' | 'double'>
  /**
   * The multiple of the number.
   */
  multipleOf: Maybe<number>
  /**
   * The maximum value of the number.
   */
  maximum: Maybe<number>
  /**
   * Whether the maximum value is exclusive.
   */
  exclusiveMaximum: boolean
  /**
   * The minimum value of the number.
   */
  minimum: Maybe<number>
  /**
   * Whether the minimum value is exclusive.
   */
  exclusiveMinimum: boolean
  /**
   * Whether the number is read-only.
   */
  readOnly: boolean
  /**
   * Whether the number is write-only.
   */
  writeOnly: boolean
  /**
   * Whether the number is deprecated.
   */
  deprecated: boolean
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `nothing` otherwise.
   */
  not: Maybe<OasUnknown> = nothing

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  constructor(fields: NumberFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable ?? false
    this.default = fields.default
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.enums = fields.enums
    this.format = fields.format
    this.multipleOf = fields.multipleOf
    this.maximum = fields.maximum
    this.exclusiveMaximum = fields.exclusiveMaximum ?? false
    this.minimum = fields.minimum
    this.exclusiveMinimum = fields.exclusiveMinimum ?? false
    this.readOnly = fields.readOnly ?? false
    this.writeOnly = fields.writeOnly ?? false
    this.deprecated = fields.deprecated ?? false
    this[leftOutFlags] = toLeftOutFlags(fields, ['nullable', 'readOnly', 'writeOnly', 'deprecated'])
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Whether the value is `readOnly`: sent by the API only, never in a request. */
  isReadOnly(): boolean {
    return this.readOnly
  }

  /** Whether the value is `writeOnly`: sent in a request only, never by the API. */
  isWriteOnly(): boolean {
    return this.writeOnly
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable`, `readOnly`, `writeOnly` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasNumber {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isNumberValue, nullable })
    const { example, examples } = site.valueOr(this)
    const copy = new OasNumber<boolean | undefined>({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      nullable,
      default: toSiblingValue(siblings.default, isNumberValue, nullable).or(this.default),
      enums: toSiblingEnums(siblings.enums, isNumberValue, nullable).or(this.enums),
      format: toFittingValue(siblings.format, isNumberFormat).or(this.format),
      multipleOf: siblings.multipleOf.or(this.multipleOf),
      maximum: siblings.maximum.or(this.maximum),
      exclusiveMaximum: siblings.exclusiveMaximum ?? this.exclusiveMaximum,
      minimum: siblings.minimum.or(this.minimum),
      exclusiveMinimum: siblings.exclusiveMinimum ?? this.exclusiveMinimum,
      readOnly: this.readOnly || siblings.readOnly || undefined,
      writeOnly: this.writeOnly || siblings.writeOnly || undefined,
      deprecated: siblings.deprecated ?? toWrittenFlag(this, 'deprecated'),
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    if (site.isNothing()) {
      // Keywords of `ref` that limit the values make a new schema, which the examples of this one do not describe.
      removeLimitedExamples({ copy, target: this, siblings })
    }

    return copy
  }

  traverse(path: SchemaPath): OasSchema | OasRef<'schema'> {
    return traverseSchema(this, path)
  }

  resolve(): OasNumber<Nullable> {
    return this
  }

  resolveOnce(): OasNumber<Nullable> {
    return this
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
