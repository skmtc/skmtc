import { nothing, Maybe } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, isBooleanValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasBoolean}.
 *
 * @template Nullable - Whether the boolean can be null (affects type unions)
 */
export type BooleanFields<Nullable extends boolean | undefined> = {
  /** A short summary of the boolean schema */
  title: Maybe<string>
  /** A description of the boolean schema */
  description: Maybe<string>
  /** Whether the boolean value can be null */
  nullable?: Nullable
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example value for the boolean (null allowed if Nullable is true) */
  example: Maybe<Nullable extends true ? boolean | null : boolean>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Array of valid enum values for the boolean (null allowed if Nullable is true) */
  enums: Maybe<Nullable extends true ? (boolean | null)[] : boolean[]>
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<Nullable extends true ? boolean | null : boolean>
  /** Default value for the boolean (null allowed if Nullable is true) */
  default: Maybe<Nullable extends true ? boolean | null : boolean>
  /** Whether the boolean is read-only */
  readOnly?: boolean
  /** Whether the boolean is write-only */
  writeOnly?: boolean
  /** Whether the boolean is deprecated */
  deprecated?: boolean
}

/**
 * A boolean schema: the {@link OasSchema} whose `type` is `'boolean'`.
 *
 * `enums` can limit its values. For example, a schema that accepts only `true`
 * has `[true]`.
 */
export class OasBoolean<
  Nullable extends boolean | undefined = boolean | undefined
> extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    const: nothing,
    enums: nothing,
    default: nothing
  })

  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'boolean' useful for type narrowing and tagged unions.
   */
  type = 'boolean' as const
  /**
   * A short summary of the boolean.
   */
  title: Maybe<string>
  /**
   * A description of the boolean.
   */
  description: Maybe<string>
  /**
   * Indicates whether value can be null.
   */
  nullable: Nullable | undefined

  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * An example of the boolean.
   */
  example: Maybe<Nullable extends true ? boolean | null : boolean>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>

  /**
   * Possible values the boolean can have
   */
  enums: Maybe<Nullable extends true ? (boolean | null)[] : boolean[]>
  /**
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows. `nothing` when the schema has no `const`. A
   * `const` also sets `enums` to that one value, so a one-value `enums` is not
   * always a `const`: a 3.0 one-value `enum` leaves `const` as `nothing`.
   */
  const: Maybe<Nullable extends true ? boolean | null : boolean>
  /**
   * The default value of the boolean.
   */
  default: Maybe<Nullable extends true ? boolean | null : boolean>

  /** Whether the boolean is read-only */
  readOnly: boolean | undefined
  /** Whether the boolean is write-only */
  writeOnly: boolean | undefined
  /** Whether the boolean is deprecated */
  deprecated: boolean | undefined
  /**
   * Creates a new OasBoolean instance.
   *
   * @param fields - Boolean configuration fields including validation constraints and metadata
   * @param context - Optional ParseContext. When passed and attribution is
   *                  enabled, the current StackTrail is snapshotted onto the
   *                  instance (via the {@link OasBase} base).
   */
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: BooleanFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.enums = fields.enums
    this.const = fields.const ?? nothing
    this.default = fields.default
    this.readOnly = fields.readOnly
    this.writeOnly = fields.writeOnly
    this.deprecated = fields.deprecated
  }

  /**
   * Determines if this boolean is a reference object.
   *
   * @returns Always returns false since this is a concrete boolean instance, not a reference
   */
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
  clone(ref?: OasRef<'schema'>): OasBoolean {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasBoolean<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isBooleanValue, nullable)).or(this.example),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      nullable,
      enums: Maybe.fromUndefined(toSiblingEnums(ref?.enums, isBooleanValue, nullable)).or(this.enums),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isBooleanValue, nullable)).or(this.const),
      default: Maybe.fromUndefined(toSiblingValue(ref?.default, isBooleanValue, nullable)).or(this.default),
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

  /**
   * Resolves this boolean object.
   *
   * @returns The boolean instance itself since it's already a concrete object, not a reference
   */
  resolve(): OasBoolean<Nullable> {
    return this
  }

  /**
   * Resolves this boolean object one level.
   *
   * @returns The boolean instance itself since it's already a concrete object, not a reference
   */
  resolveOnce(): OasBoolean<Nullable> {
    return this
  }

  /**
   * Converts this OAS boolean to an OpenAPI v3 JSON schema representation.
   *
   * @param options - Conversion options (currently unused for boolean schemas)
   * @returns OpenAPI v3 boolean schema object with type and all validation constraints
   */
}
