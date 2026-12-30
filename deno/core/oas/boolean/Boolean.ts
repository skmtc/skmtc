import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { removeLimitedExamples, toSiteExamples, toSiblingAnnotations, toSiblingEnums, toSiblingValue, isBooleanValue, toSiblings } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import { leftOutFlags, type LeftOutFlags, toLeftOutFlags, toWrittenFields, toWrittenFlag } from '@/oas/writtenFlags.ts'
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
  nullable: NonNullable<Nullable> | false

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
   * The default value of the boolean.
   */
  default: Maybe<Nullable extends true ? boolean | null : boolean>

  /** Whether the boolean is read-only */
  readOnly: boolean
  /** Whether the boolean is write-only */
  writeOnly: boolean
  /** Whether the boolean is deprecated */
  deprecated: boolean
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
   * not read what. `nothing` otherwise.
   */
  not: Maybe<OasUnknown> = nothing

  /** The flags that were left out, for `toJSON`: see {@link toWrittenFlag}. */
  readonly [leftOutFlags]: LeftOutFlags

  constructor(fields: BooleanFields<Nullable>, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.nullable = fields.nullable ?? false
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.examples = fields.examples ?? nothing
    this.enums = fields.enums
    this.default = fields.default
    this.readOnly = fields.readOnly ?? false
    this.writeOnly = fields.writeOnly ?? false
    this.deprecated = fields.deprecated ?? false
    this[leftOutFlags] = toLeftOutFlags(fields, ['nullable', 'readOnly', 'writeOnly', 'deprecated'])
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
  clone(ref?: OasRef<'schema'>): OasBoolean {
    const siblings = toSiblings(ref?.siblings)
    const nullable = this.nullable || siblings.nullable || undefined
    // The `example` and `examples` of `ref` that this schema takes. With these, the copy has none from this schema.
    const site = toSiteExamples({ siblings, check: isBooleanValue, nullable })
    const { example, examples } = site.valueOr(this)
    const copy = new OasBoolean<boolean | undefined>({
      ...toSiblingAnnotations(this, siblings),
      example,
      examples,
      nullable,
      enums: toSiblingEnums(siblings.enums, isBooleanValue, nullable).or(this.enums),
      default: toSiblingValue(siblings.default, isBooleanValue, nullable).or(this.default),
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

  /** The fields for `JSON.stringify`. A flag that was left out is not written. */
  toJSON(): object {
    return toWrittenFields(this)
  }
}
