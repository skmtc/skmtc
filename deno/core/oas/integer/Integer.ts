import { emptyRecord } from '@/helpers/empty.ts'
import { fromUndefined } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, firstDefined, isIntegerValue, isIntegerFormat } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasSchema, ToJsonSchemaOptions } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
/**
 * Constructor fields for {@link OasInteger}.
 *
 * @template Nullable - Whether the integer value can be null
 */
export type IntegerFields<Nullable extends boolean | undefined> = {
  /** A short summary of the integer schema */
  title?: Maybe<string> | undefined
  /** A description of the integer schema */
  description?: Maybe<string> | undefined
  /** Whether the integer value can be null */
  nullable?: Nullable
  /** Integer format specification (int32 or int64) */
  format?: Maybe<'int32' | 'int64'> | undefined
  /** Default value for the integer */
  default?: Maybe<Nullable extends true ? number | null : number> | undefined
  /** Array of allowed enum values */
  enums?: Maybe<Nullable extends true ? (number | null)[] : number[]> | undefined
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the integer */
  example?: Maybe<Nullable extends true ? number | null : number> | undefined
  /** Number must be a multiple of this value */
  multipleOf?: Maybe<number> | undefined
  /** Maximum value (inclusive by default) */
  maximum?: Maybe<number> | undefined
  /** Whether maximum is exclusive */
  exclusiveMaximum?: boolean
  /** Minimum value (inclusive by default) */
  minimum?: Maybe<number> | undefined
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
  nullable: Nullable | undefined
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

  constructor(fields: IntegerFields<Nullable> = {}, context?: ParseContextType) {
    super(context)
    this.title = toProse(fields.title)
    this.description = toProse(fields.description)
    this.nullable = fields.nullable
    this.format = fromUndefined(fields.format)
    this.enums = fromUndefined(fields.enums)
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fromUndefined(fields.example)
    this.multipleOf = fromUndefined(fields.multipleOf)
    this.maximum = fromUndefined(fields.maximum)
    this.exclusiveMaximum = fields.exclusiveMaximum ?? false
    this.minimum = fromUndefined(fields.minimum)
    this.exclusiveMinimum = fields.exclusiveMinimum ?? false
    this.default = fromUndefined(fields.default)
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
      example: firstDefined(toSiblingValue(ref?.example, isIntegerValue, nullable), this.example),
      nullable,
      format: toSiblingValue(ref?.format, isIntegerFormat) ?? this.format,
      enums: firstDefined(toSiblingEnums(ref?.enums, isIntegerValue, nullable), this.enums),
      multipleOf: ref?.multipleOf ?? this.multipleOf,
      maximum: ref?.maximum ?? this.maximum,
      exclusiveMaximum: ref?.exclusiveMaximum ?? this.exclusiveMaximum,
      minimum: ref?.minimum ?? this.minimum,
      exclusiveMinimum: ref?.exclusiveMinimum ?? this.exclusiveMinimum,
      default: firstDefined(toSiblingValue(ref?.default, isIntegerValue, nullable), this.default),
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

  // deno-lint-ignore no-unused-vars
  toJsonSchema(options?: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject {
    return {
      type: 'integer',
      title: omitNothing(this.title),
      description: omitNothing(this.description),
      nullable: this.nullable,
      format: omitNothing(this.format),
      enum: omitNothing(this.enums),
      example: omitNothing(this.example),
      multipleOf: omitNothing(this.multipleOf),
      maximum: omitNothing(this.maximum),
      exclusiveMaximum: this.exclusiveMaximum || undefined,
      minimum: omitNothing(this.minimum),
      exclusiveMinimum: this.exclusiveMinimum || undefined,
      default: omitNothing(this.default),
      readOnly: this.readOnly,
      writeOnly: this.writeOnly
    }
  }
}
