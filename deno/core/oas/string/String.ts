import { emptyRecord } from '@/helpers/empty.ts'
import { fromUndefined } from '@/dsl/Nothing.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, firstDefined, isStringValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema, ToJsonSchemaOptions } from '../schema/Schema.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasString}.
 *
 * @template Nullable - Whether the string value can be null
 */
export type StringFields<Nullable extends boolean | undefined> = {
  /** A short summary of the string schema */
  title?: Maybe<string> | undefined
  /** A description of the string schema */
  description?: Maybe<string> | undefined
  /** String format (e.g., 'email', 'date-time', 'uri') */
  format?: Maybe<string> | undefined
  /** Default value for the string */
  default?: Maybe<Nullable extends true ? string | null : string> | undefined
  /** Regular expression pattern for validation */
  pattern?: Maybe<string> | undefined
  /** Array of allowed enum values */
  enums?: Maybe<Nullable extends true ? (string | null)[] : string[]> | undefined
  /** Maximum length constraint */
  maxLength?: Maybe<number> | undefined
  /** Minimum length constraint */
  minLength?: Maybe<number> | undefined
  /** Whether the string value can be null */
  nullable?: Nullable
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the string */
  example?: Maybe<Nullable extends true ? string | null : string> | undefined
  /** Whether the string is read-only */
  readOnly?: boolean
  /** Whether the string is write-only */
  writeOnly?: boolean
  /** Whether the string is deprecated */
  deprecated?: boolean
}

/**
 * A string schema: the {@link OasSchema} whose `type` is `'string'`. A string
 * enum is also one, with its values in `enums`.
 *
 * `format` can be any text, because the parser keeps what the document has.
 * `nullable` does not add `null` to `enums`.
 */
export class OasString<Nullable extends boolean | undefined = boolean | undefined> extends OasBase {
  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'string' useful for type narrowing and tagged unions.
   */
  type = 'string' as const
  /**
   * A short summary of the string.
   */
  title: Maybe<string>
  /**
   * A description of the string.
   */
  description: Maybe<string>
  /**
   * The format of the string.
   */
  format: Maybe<string>
  /**
   * An array of allowed values for the string.
   */
  enums: Maybe<Nullable extends true ? (string | null)[] : string[]>
  /**
   * The maximum length of the string.
   */
  maxLength: Maybe<number>
  /**
   * The minimum length of the string.
   */
  minLength: Maybe<number>
  /**
   * Indicates whether value can be null.
   */
  nullable: Nullable | undefined
  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /** An example of the string. */
  example: Maybe<Nullable extends true ? string | null : string>
  /**
   * The pattern of the string.
   */
  pattern: Maybe<string>
  /**
   * The default value of the string.
   */
  default: Maybe<Nullable extends true ? string | null : string>
  /**
   * Whether the string is read-only.
   */
  readOnly: boolean | undefined
  /**
   * Whether the string is write-only.
   */
  writeOnly: boolean | undefined
  /**
   * Whether the string is deprecated.
   */
  deprecated: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: StringFields<Nullable> = {}, context?: ParseContextType) {
    super(context)
    this.title = toProse(fields.title)
    this.description = toProse(fields.description)
    this.format = fromUndefined(fields.format)
    this.enums = fromUndefined(fields.enums)
    this.nullable = fields.nullable
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fromUndefined(fields.example)
    this.maxLength = fromUndefined(fields.maxLength)
    this.minLength = fromUndefined(fields.minLength)
    this.pattern = fromUndefined(fields.pattern)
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
  clone(ref?: OasRef<'schema'>): OasString {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasString<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: firstDefined(toSiblingValue(ref?.example, isStringValue, nullable), this.example),
      format: ref?.format ?? this.format,
      enums: firstDefined(toSiblingEnums(ref?.enums, isStringValue, nullable), this.enums),
      nullable,
      maxLength: ref?.maxLength ?? this.maxLength,
      minLength: ref?.minLength ?? this.minLength,
      pattern: ref?.pattern ?? this.pattern,
      default: firstDefined(toSiblingValue(ref?.default, isStringValue, nullable), this.default),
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

  resolve(): OasString<Nullable> {
    return this
  }

  resolveOnce(): OasString<Nullable> {
    return this
  }

  // deno-lint-ignore no-unused-vars
  toJsonSchema(options?: ToJsonSchemaOptions): OpenAPIV3.NonArraySchemaObject {
    return {
      type: 'string',
      title: omitNothing(this.title),
      description: omitNothing(this.description),
      nullable: this.nullable,
      example: omitNothing(this.example),
      format: omitNothing(this.format),
      enum: omitNothing(this.enums),
      maxLength: omitNothing(this.maxLength),
      minLength: omitNothing(this.minLength),
      pattern: omitNothing(this.pattern),
      default: omitNothing(this.default),
      readOnly: this.readOnly,
      writeOnly: this.writeOnly
    }
  }
}
