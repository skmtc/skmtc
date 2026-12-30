import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toFittingValue, toSiteExamples, toSiblingAnnotations, toSiblingEnums, toSiblingValue, isIntegerValue, isIntegerFormat, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields, toWrittenFlag } from '@/oas/writtenFlags.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
/**
 * Constructor fields for {@link OasInteger}.
 *
 * @template Nullable - Whether the integer value can be null
 */
export type IntegerFields<Nullable extends boolean | undefined> = {
  /** A short summary of the integer schema */
  title: Maybe<string>
  /** A description of the integer schema */
  description: Maybe<string>
  /** Whether the integer value can be null */
  nullable?: Nullable
  /** Integer format specification (int32 or int64) */
  format: Maybe<'int32' | 'int64'>
  /** Default value for the integer */
  default: Maybe<Nullable extends true ? number | null : number>
  /** Array of allowed enum values */
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the integer */
  example: Maybe<Nullable extends true ? number | null : number>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Number must be a multiple of this value */
  multipleOf: Maybe<number>
  /** Maximum value (inclusive by default) */
  maximum: Maybe<number>
  /** Whether maximum is exclusive */
  exclusiveMaximum?: boolean
  /** Minimum value (inclusive by default) */
  minimum: Maybe<number>
  /** Whether minimum is exclusive */
  exclusiveMinimum?: boolean
  /** Whether the integer is read-only */
  readOnly?: boolean
  /** Whether the integer is write-only */
  writeOnly?: boolean
  /** Whether the integer is deprecated */
  deprecated?: boolean
}

/**
 * An integer schema: the {@link OasSchema} whose `type` is `'integer'`. A
 * schema of `type: number` is an {@link OasNumber}.
 *
 * - The parser keeps only the formats `int32` and `int64`. For another one,
 *   such as `uint32`, `format` is `undefined`.
 * - In each OpenAPI version, an exclusive limit is in `maximum` or `minimum`,
 *   and `exclusiveMaximum` or `exclusiveMinimum` is `true`.
 */
export class OasInteger<
  Nullable extends boolean | undefined = boolean | undefined
> extends OasBase {
  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'integer' useful for type narrowing and tagged unions.
   */
  type = 'integer' as const
  /**
   * A short summary of the integer.
   */
  title: Maybe<string>
  /**
   * A description of the integer.
   */
  description: Maybe<string>
  /**
   * Indicates whether value can be null.
   */
  nullable: NonNullable<Nullable> | false
  /**
   * The format of the integer.
   */
  format: Maybe<'int32' | 'int64'>
  /**
   * An array of allowed values for the integer.
   */
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the integer.
   */
  example: Maybe<Nullable extends true ? number | null : number>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /**
   * The multiple of the integer.
   */
  multipleOf: Maybe<number>
  /**
   * The maximum value of the integer.
   */
  maximum: Maybe<number>
  /**
   * Whether the maximum value is exclusive.
   */
  exclusiveMaximum: boolean
  /**
   * The minimum value of the integer.
   */
  minimum: Maybe<number>
  /**
   * Whether the minimum value is exclusive.
   */
  exclusiveMinimum: boolean
  /**
   * The default value of the integer.
   */
  default: Maybe<Nullable extends true ? number | null : number>
  /**
   * Whether the integer is read-only.
   */
  readOnly: boolean
  /**
   * Whether the integer is write-only.
   */
  writeOnly: boolean
  /**
   * Whether the integer is deprecated.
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

  constructor(fields: IntegerFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable ?? false
    this.format = fields.format
    this.enums = fields.enums
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.multipleOf = fields.multipleOf
    this.maximum = fields.maximum
    this.exclusiveMaximum = fields.exclusiveMaximum ?? false
    this.minimum = fields.minimum
    this.exclusiveMinimum = fields.exclusiveMinimum ?? false
    this.default = fields.default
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
  clone(ref?: OasRef<'schema'>): OasInteger {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isIntegerValue, nullable })
    const { example, examples } = site.valueOr(this)
    const copy = new OasInteger<boolean | undefined>({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      nullable,
      format: toFittingValue(siblings.format, isIntegerFormat).or(this.format),
      enums: toSiblingEnums(siblings.enums, isIntegerValue, nullable).or(this.enums),
      multipleOf: siblings.multipleOf.or(this.multipleOf),
      maximum: siblings.maximum.or(this.maximum),
      exclusiveMaximum: siblings.exclusiveMaximum ?? this.exclusiveMaximum,
      minimum: siblings.minimum.or(this.minimum),
      exclusiveMinimum: siblings.exclusiveMinimum ?? this.exclusiveMinimum,
      default: toSiblingValue(siblings.default, isIntegerValue, nullable).or(this.default),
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

  resolve(): OasInteger<Nullable> {
    return this
  }

  resolveOnce(): OasInteger<Nullable> {
    return this
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
