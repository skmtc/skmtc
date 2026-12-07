import { emptyRecord } from '@/helpers/empty.ts'
import { fromUndefined } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, firstDefined, isNumberValue, isNumberFormat } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasSchema, ToJsonSchemaOptions } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasNumber}.
 *
 * @template Nullable - Whether the number can be null (affects type unions)
 */
export type NumberFields<Nullable extends boolean | undefined> = {
  /** A short summary of the number schema */
  title?: Maybe<string> | undefined
  /** A description of the number schema */
  description?: Maybe<string> | undefined
  /** Whether the number value can be null */
  nullable?: Nullable
  /** Default value for the number (null allowed if Nullable is true) */
  default?: Maybe<Nullable extends true ? number | null : number> | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the number (null allowed if Nullable is true) */
  example?: Maybe<Nullable extends true ? number | null : number> | undefined
  /** Array of valid enum values for the number (null allowed if Nullable is true) */
  enums?: Maybe<Nullable extends true ? (number | null)[] : number[]> | undefined
  /** The format of the number (float or double precision) */
  format?: Maybe<'float' | 'double'> | undefined
  /** Value must be a multiple of this number */
  multipleOf?: Maybe<number> | undefined
  /** Maximum value allowed (inclusive by default) */
  maximum?: Maybe<number> | undefined
  /** Whether the maximum value is exclusive */
  exclusiveMaximum?: boolean
  /** Minimum value allowed (inclusive by default) */
  minimum?: Maybe<number> | undefined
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
  nullable: Nullable | undefined
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the number.
   */
  example: Maybe<Nullable extends true ? number | null : number>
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
  readOnly: boolean | undefined
  /**
   * Whether the number is write-only.
   */
  writeOnly: boolean | undefined
  /**
   * Whether the number is deprecated.
   */
  deprecated: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: NumberFields<Nullable> = {}, context?: ParseContextType) {
    super(context)
    this.title = toProse(fields.title)
    this.description = toProse(fields.description)
    this.nullable = fields.nullable
    this.default = fromUndefined(fields.default)
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fromUndefined(fields.example)
    this.enums = fromUndefined(fields.enums)
    this.format = fromUndefined(fields.format)
    this.multipleOf = fromUndefined(fields.multipleOf)
    this.maximum = fromUndefined(fields.maximum)
    this.exclusiveMaximum = fields.exclusiveMaximum ?? false
    this.minimum = fromUndefined(fields.minimum)
    this.exclusiveMinimum = fields.exclusiveMinimum ?? false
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
  clone(ref?: OasRef<'schema'>): OasNumber {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasNumber<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: firstDefined(toSiblingValue(ref?.example, isNumberValue, nullable), this.example),
      nullable,
      default: firstDefined(toSiblingValue(ref?.default, isNumberValue, nullable), this.default),
      enums: firstDefined(toSiblingEnums(ref?.enums, isNumberValue, nullable), this.enums),
      format: toSiblingValue(ref?.format, isNumberFormat) ?? this.format,
      multipleOf: ref?.multipleOf ?? this.multipleOf,
      maximum: ref?.maximum ?? this.maximum,
      exclusiveMaximum: ref?.exclusiveMaximum ?? this.exclusiveMaximum,
      minimum: ref?.minimum ?? this.minimum,
      exclusiveMinimum: ref?.exclusiveMinimum ?? this.exclusiveMinimum,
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

  resolve(): OasNumber<Nullable> {
    return this
  }

  resolveOnce(): OasNumber<Nullable> {
    return this
  }

  // deno-lint-ignore no-unused-vars
  toJsonSchema(options?: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject {
    return {
      type: 'number',
      title: omitNothing(this.title),
      description: omitNothing(this.description),
      nullable: this.nullable,
      example: omitNothing(this.example),
      enum: omitNothing(this.enums),
      format: omitNothing(this.format),
      multipleOf: omitNothing(this.multipleOf),
      maximum: omitNothing(this.maximum),
      exclusiveMaximum: this.exclusiveMaximum || undefined,
      minimum: omitNothing(this.minimum),
      exclusiveMinimum: this.exclusiveMinimum || undefined,
      readOnly: this.readOnly,
      writeOnly: this.writeOnly
    }
  }
}
