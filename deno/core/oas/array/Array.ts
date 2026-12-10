import { nothing, Maybe } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingEnums, toSiblingValue, isArrayValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * Constructor fields for {@link OasArray}.
 *
 * @template Nullable - Whether the array value can be null
 */
export type ArrayFields<Nullable extends boolean | undefined> = {
  /** Schema definition for array items */
  items: OasFlatSchema | OasRef<'schema'>
  /** A short summary of the array schema */
  title: Maybe<string>
  /** A description of the array schema */
  description: Maybe<string>
  /** Whether the array value can be null */
  nullable?: Nullable
  /** Whether array items must be unique */
  uniqueItems?: boolean
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
  /** Example array value */
  example: Maybe<Nullable extends true ? unknown[] | null : unknown[]>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  /** Maximum number of items allowed */
  maxItems: Maybe<number>
  /** Minimum number of items required */
  minItems: Maybe<number>
  /** Array of allowed enum values for the entire array */
  enums: Maybe<Nullable extends true ? (unknown | null)[] : unknown[]>
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<Nullable extends true ? unknown[] | null : unknown[]>
  /** Default value for the array */
  defaultValue: Maybe<Nullable extends true ? unknown[] | null : unknown[]>
  /** Whether the array is read-only */
  readOnly?: boolean
  /** Whether the array is write-only */
  writeOnly?: boolean
  /** Whether the array is deprecated */
  deprecated?: boolean
}

/**
 * An array schema: the {@link OasSchema} whose `type` is `'array'`. Its
 * `items` are a schema or a reference to one.
 *
 * - The default value is in `defaultValue`. The string, number, integer and
 *   boolean schemas have it in `default`.
 * - When the document gives no `items`, they are an {@link OasUnknown}.
 * - The parser does not read `prefixItems`, so a tuple has only its `items`.
 * - The parser cannot read `items: true` or `items: false`. It logs an error
 *   and leaves out the component, operation or response that has the schema.
 */
export class OasArray<Nullable extends boolean | undefined = boolean | undefined> extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    example: nothing,
    examples: nothing,
    maxItems: nothing,
    minItems: nothing,
    const: nothing,
    enums: nothing,
    defaultValue: nothing
  })

  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'array' useful for type narrowing and tagged unions.
   */
  type = 'array' as const
  /**
   * Defines the type of items in the array.
   */
  items: OasFlatSchema | OasRef<'schema'>
  /**
   * A short summary of the array.
   */
  title: Maybe<string>
  /**
   * A description of the array.
   */
  description: Maybe<string>
  /**
   * Indicates whether value can be null.
   */
  nullable: Nullable | undefined
  /**
   * Indicates whether the array items must be unique.
   */
  uniqueItems: boolean

  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>

  /**
   * An example of the array.
   */
  example: Maybe<Nullable extends true ? unknown[] | null : unknown[]>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /**
   * The maximum number of items in the array.
   */
  maxItems: Maybe<number>
  /**
   * The minimum number of items in the array.
   */
  minItems: Maybe<number>

  /**
   * The enum values for the array.
   */
  enums: Maybe<Nullable extends true ? (unknown | null)[] : unknown[]>
  /**
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows. `nothing` when the schema has no `const`. A
   * `const` also sets `enums` to that one value, so a one-value `enums` is not
   * always a `const`: a 3.0 one-value `enum` leaves `const` as `nothing`.
   */
  const: Maybe<Nullable extends true ? unknown[] | null : unknown[]>

  /**
   * The default value for the array.
   */
  defaultValue: Maybe<Nullable extends true ? unknown[] | null : unknown[]>

  /**
   * Creates a new OasArray instance.
   *
   * @param fields - Array configuration fields including items schema, validation constraints, and metadata
   */
  /**
   * Whether the array is read-only.
   */
  readOnly: boolean | undefined
  /**
   * Whether the array is write-only.
   */
  writeOnly: boolean | undefined
  /**
   * Whether the array is deprecated.
   */
  deprecated: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: ArrayFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.items = fields.items
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable
    this.uniqueItems = fields.uniqueItems ?? false
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.maxItems = fields.maxItems
    this.minItems = fields.minItems
    this.enums = fields.enums
    this.const = fields.const ?? nothing
    this.defaultValue = fields.defaultValue
    this.readOnly = fields.readOnly
    this.writeOnly = fields.writeOnly
    this.deprecated = fields.deprecated
  }

  /**
   * Determines if this array is a reference object.
   *
   * @returns Always returns false since this is a concrete array instance, not a reference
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
  clone(ref?: OasRef<'schema'>): OasArray {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasArray<boolean | undefined>({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isArrayValue, nullable)).or(this.example),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      items: this.items,
      nullable,
      uniqueItems: ref?.uniqueItems ?? this.uniqueItems,
      maxItems: Maybe.fromUndefined(ref?.maxItems).or(this.maxItems),
      minItems: Maybe.fromUndefined(ref?.minItems).or(this.minItems),
      enums: Maybe.fromUndefined(toSiblingEnums(ref?.enums, isArrayValue, nullable)).or(this.enums),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isArrayValue, nullable)).or(this.const),
      defaultValue: Maybe.fromUndefined(toSiblingValue(ref?.default, isArrayValue, nullable)).or(this.defaultValue),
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
   * Resolves this array object.
   *
   * @returns The array instance itself since it's already a concrete object, not a reference
   */
  resolve(): OasArray<Nullable> {
    return this
  }

  /**
   * Resolves this array object one level.
   *
   * @returns The array instance itself since it's already a concrete object, not a reference
   */
  resolveOnce(): OasArray<Nullable> {
    return this
  }
}
