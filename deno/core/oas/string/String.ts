import { nothing, Maybe } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, isStringValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasString}.
 *
 * @template Nullable - Whether the string value can be null
 */
export type StringFields<Nullable extends boolean | undefined> = {
  /** A short summary of the string schema */
  title: Maybe<string>
  /** A description of the string schema */
  description: Maybe<string>
  /** String format (e.g., 'email', 'date-time', 'uri') */
  format: Maybe<string>
  /** Default value for the string */
  default: Maybe<Nullable extends true ? string | null : string>
  /** Regular expression pattern for validation */
  pattern: Maybe<string>
  /** Array of allowed enum values */
  enums: Maybe<Nullable extends true ? (string | null)[] : string[]>
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<Nullable extends true ? string | null : string>
  /** Maximum length constraint */
  maxLength: Maybe<number>
  /** Minimum length constraint */
  minLength: Maybe<number>
  /** Whether the string value can be null */
  nullable?: Nullable
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the string */
  example: Maybe<Nullable extends true ? string | null : string>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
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
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    format: nothing,
    default: nothing,
    pattern: nothing,
    const: nothing,
    enums: nothing,
    maxLength: nothing,
    minLength: nothing,
    example: nothing,
    examples: nothing
  })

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
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows. `nothing` when the schema has no `const`. A
   * `const` also sets `enums` to that one value, so a one-value `enums` is not
   * always a `const`: a 3.0 one-value `enum` leaves `const` as `nothing`.
   */
  const: Maybe<Nullable extends true ? string | null : string>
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
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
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

  constructor(fields: StringFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.format = fields.format
    this.enums = fields.enums
    this.const = fields.const ?? nothing
    this.nullable = fields.nullable
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.maxLength = fields.maxLength
    this.minLength = fields.minLength
    this.pattern = fields.pattern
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
  clone(ref?: OasRef<'schema'>): OasString {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasString<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isStringValue, nullable)).or(this.example),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      format: Maybe.fromUndefined(ref?.format).or(this.format),
      enums: Maybe.fromUndefined(toSiblingEnums(ref?.enums, isStringValue, nullable)).or(this.enums),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isStringValue, nullable)).or(this.const),
      nullable,
      maxLength: Maybe.fromUndefined(ref?.maxLength).or(this.maxLength),
      minLength: Maybe.fromUndefined(ref?.minLength).or(this.minLength),
      pattern: Maybe.fromUndefined(ref?.pattern).or(this.pattern),
      default: Maybe.fromUndefined(toSiblingValue(ref?.default, isStringValue, nullable)).or(this.default),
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

}
