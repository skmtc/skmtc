import { nothing, Present, Maybe } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, isIntegerValue, isIntegerFormat } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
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
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<Nullable extends true ? number | null : number>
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
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    format: nothing,
    default: nothing,
    const: nothing,
    enums: nothing,
    example: nothing,
    examples: nothing,
    multipleOf: nothing,
    maximum: nothing,
    minimum: nothing
  })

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
  nullable: Nullable | undefined
  /**
   * The format of the integer.
   */
  format: Maybe<'int32' | 'int64'>
  /**
   * An array of allowed values for the integer.
   */
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>
  /**
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows. `nothing` when the schema has no `const`. A
   * `const` also sets `enums` to that one value, so a one-value `enums` is not
   * always a `const`: a 3.0 one-value `enum` leaves `const` as `nothing`.
   */
  const: Maybe<Nullable extends true ? number | null : number>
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
  readOnly: boolean | undefined
  /**
   * Whether the integer is write-only.
   */
  writeOnly: boolean | undefined
  /**
   * Whether the integer is deprecated.
   */
  deprecated: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: IntegerFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable
    this.format = fields.format
    this.enums = fields.enums
    this.const = fields.const ?? nothing
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.multipleOf = fields.multipleOf
    this.maximum = fields.maximum
    this.exclusiveMaximum = fields.exclusiveMaximum ?? false
    this.minimum = fields.minimum
    this.exclusiveMinimum = fields.exclusiveMinimum ?? false
    this.default = fields.default
    this.readOnly = fields.readOnly
    this.writeOnly = fields.writeOnly
    this.deprecated = fields.deprecated
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Whether the value is `readOnly`: sent by the API only, never in a request. */
  isReadOnly(): boolean {
    return this.readOnly === true
  }

  /** Whether the value is `writeOnly`: sent in a request only, never by the API. */
  isWriteOnly(): boolean {
    return this.writeOnly === true
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable`, `readOnly`, `writeOnly` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasInteger {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasInteger<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isIntegerValue, nullable)).or(this.example),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      nullable,
      format: isIntegerFormat(ref?.format) ? new Present(ref.format) : this.format,
      enums: Maybe.fromUndefined(toSiblingEnums(ref?.enums, isIntegerValue, nullable)).or(this.enums),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isIntegerValue, nullable)).or(this.const),
      multipleOf: Maybe.fromUndefined(ref?.multipleOf).or(this.multipleOf),
      maximum: Maybe.fromUndefined(ref?.maximum).or(this.maximum),
      exclusiveMaximum: ref?.exclusiveMaximum ?? this.exclusiveMaximum,
      minimum: Maybe.fromUndefined(ref?.minimum).or(this.minimum),
      exclusiveMinimum: ref?.exclusiveMinimum ?? this.exclusiveMinimum,
      default: Maybe.fromUndefined(toSiblingValue(ref?.default, isIntegerValue, nullable)).or(this.default),
      readOnly: this.readOnly || ref?.readOnly || undefined,
      writeOnly: this.writeOnly || ref?.writeOnly || undefined,
      deprecated: ref?.deprecated ?? this.deprecated,
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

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

}
