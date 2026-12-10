import { nothing, Maybe } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import { type JsonValue, isJsonValue } from '@/types/JsonValue.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, toSiblingValue } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

export type UnknownFields = {
  title: Maybe<string>
  description: Maybe<string>
  extensionFields?: Readonly<Record<string, unknown>>
  example: Maybe<JsonValue>
  /** The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2). Left out, it is `nothing`. */
  const?: Maybe<JsonValue>
  /** Every entry of the schema's `examples` array, in document order. Left out, it is `nothing`. */
  examples?: Maybe<JsonValue[]>
  nullable?: boolean
}

/**
 * Object representing an unknown type in the OpenAPI Specification.
 *
 * JSON schema treats a definition without any type information as 'any'.
 * Since this is not useful in an API context, we use OasUnknown to
 * represent types that are not specified.
 */
export class OasUnknown extends OasBase {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler = Object.freeze({
    title: nothing,
    description: nothing,
    const: nothing,
    example: nothing,
    examples: nothing
  })

  /**
   * Object is part the 'schema' set which is used
   * to define data types in an OpenAPI document.
   */
  oasType = 'schema' as const
  /**
   * Constant value 'unknown' useful for type narrowing and tagged unions.
   */
  type = 'unknown' as const
  /**
   * A short summary of the unknown type.
   */
  title: Maybe<string>
  /**
   * A description of the unknown type.
   */
  description: Maybe<string>

  /** Specification Extension fields */
  extensionFields: Readonly<Record<string, unknown>>
  /** An example of the unknown type. */
  example: Maybe<JsonValue>
  /**
   * The value of the schema's `const` keyword (OpenAPI 3.1 and 3.2): the one
   * value the schema allows, `null` among them. `nothing` when the schema has
   * no `const`. A schema with no type has a `const` that is `null`, an object
   * or an array.
   */
  const: Maybe<JsonValue>
  /**
   * Every entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in
   * document order. `nothing` when the schema has none. When the schema has no
   * `example`, `example` holds the first entry.
   */
  examples: Maybe<JsonValue[]>
  /** Whether the unknown type is nullable */
  nullable: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: UnknownFields, context?: ParseContextType) {
    super(context)
    this.title = fields.title
    this.description = fields.description
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = fields.example
    this.const = fields.const ?? nothing
    this.examples = fields.examples ?? nothing
    this.nullable = fields.nullable
  }

  isRef(): this is OasRef<'schema'> {
    return false
  }

  /** Always `false`: this schema has no `readOnly`. */
  isReadOnly(): boolean {
    return false
  }

  /** Always `false`: this schema has no `writeOnly`. */
  isWriteOnly(): boolean {
    return false
  }

  /**
   * A copy of this schema with what `ref` adds at its site applied: its
   * `nullable` and the keywords next to it (`SiblingKeywords`) that
   * this type takes, a sibling's value winning. A value that does not fit
   * this type is left out (the parser reports it). For `OasRef.resolve()`.
   * This schema does not change, and the copy shares its child schemas.
   */
  clone(ref?: OasRef<'schema'>): OasUnknown {
    const nullable = this.nullable || ref?.nullable || undefined
    const copy = new OasUnknown({
      ...toSiblingAnnotations(this, ref),
      example: Maybe.fromUndefined(toSiblingValue(ref?.example, isJsonValue)).or(this.example),
      const: Maybe.fromUndefined(toSiblingValue(ref?.const, isJsonValue)).or(this.const),
      examples: Maybe.fromUndefined(ref?.examples).or(this.examples),
      nullable,
    })
    copy.stackTrail = this.stackTrail
    copy.not = this.not

    return copy
  }

  traverse(path: SchemaPath): OasSchema | OasRef<'schema'> {
    return traverseSchema(this, path)
  }

  resolve(): OasUnknown {
    return this
  }

  resolveOnce(): OasUnknown {
    return this
  }
}
