import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toSiteExamples, toSiblingAnnotations, toSiblingEnums, toSiblingValue, isStringValue, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasFlatSchema, OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields, toWrittenFlag } from '@/oas/writtenFlags.ts'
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
  /** Maximum length constraint */
  maxLength: Maybe<number>
  /** Minimum length constraint */
  minLength: Maybe<number>
  /** What the text of the string is, such as `application/json` (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  contentMediaType?: Maybe<string>
  /** The schema of the value that the text holds. Left out, it is `nothing`. */
  contentSchema?: Maybe<OasFlatSchema | OasRef<'schema'>>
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
 * One format is left out: `binary`, where the value can only be text, such as
 * a property of a JSON body. So a string with `format: 'binary'` is always a
 * file. `nullable` does not add `null` to `enums`.
 *
 * A string can hold a value of its own, such as JSON in the `data` of a
 * server-sent event. `contentMediaType` says what the text is, and
 * `contentSchema` is the schema of the value in it. The string is still a
 * string: a generator decides whether to parse it.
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
   * What the text of the string is, such as `application/json`. OpenAPI 3.1
   * and 3.2 only. The parser reads `application/octet-stream` as
   * `format: 'binary'`, and gives `nothing` here.
   */
  contentMediaType: Maybe<string>
  /**
   * The schema of the value that the text of the string holds. `nothing`
   * when the string has none. The keyword has no meaning without
   * `contentMediaType`, so the parser reads it only next to that.
   */
  contentSchema: Maybe<OasFlatSchema | OasRef<'schema'>>
  /**
   * Indicates whether value can be null.
   */
  nullable: NonNullable<Nullable> | false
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
  readOnly: boolean
  /**
   * Whether the string is write-only.
   */
  writeOnly: boolean
  /**
   * Whether the string is deprecated.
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

  constructor(fields: StringFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.format = fields.format
    this.enums = fields.enums
    this.contentMediaType = fields.contentMediaType ?? nothing
    this.contentSchema = fields.contentSchema ?? nothing
    this.nullable = fields.nullable ?? false
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.maxLength = fields.maxLength
    this.minLength = fields.minLength
    this.pattern = fields.pattern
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
  clone(ref?: OasRef<'schema'>): OasString {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isStringValue, nullable })
    const { example, examples } = site.valueOr(this)
    const copy = new OasString<boolean | undefined>({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      format: siblings.format.or(this.format),
      enums: toSiblingEnums(siblings.enums, isStringValue, nullable).or(this.enums),
      contentMediaType: this.contentMediaType,
      contentSchema: this.contentSchema,
      nullable,
      maxLength: siblings.maxLength.or(this.maxLength),
      minLength: siblings.minLength.or(this.minLength),
      pattern: siblings.pattern.or(this.pattern),
      default: toSiblingValue(siblings.default, isStringValue, nullable).or(this.default),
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

  resolve(): OasString<Nullable> {
    return this
  }

  resolveOnce(): OasString<Nullable> {
    return this
  }

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
