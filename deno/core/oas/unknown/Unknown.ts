import { emptyRecord } from '@/helpers/empty.ts'
import { type JsonValue, toJsonValue } from '@/types/JsonValue.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toSiblingAnnotations, firstDefined } from '@/oas/schema/siblings.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema, ToJsonSchemaOptions } from '../schema/Schema.ts'
import { OasBase } from '@/types/OasBase.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

export type UnknownFields = {
  title?: Maybe<string> | undefined
  description?: Maybe<string> | undefined
  extensionFields?: Readonly<Record<string, unknown>>
  example?: unknown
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
  /** Whether the unknown type is nullable */
  nullable: boolean | undefined
  /**
   * The schema's `not`, kept as an `OasUnknown` under `skmtc.config.json`
   * `parse.not: unknown`: the document says "not something", and core does
   * not read what. `undefined` otherwise.
   */
  not: OasUnknown | undefined = undefined

  constructor(fields: UnknownFields = {}, context?: ParseContextType) {
    super(context)
    this.title = toProse(fields.title)
    this.description = toProse(fields.description)
    this.extensionFields = fields.extensionFields ?? emptyRecord
    this.example = toJsonValue(fields.example)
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
      example: firstDefined(ref?.example, this.example),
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

  toJsonSchema(
    _options?: ToJsonSchemaOptions
  ): OpenAPIV3.NonArraySchemaObject | OpenAPIV3.ArraySchemaObject {
    return {
      title: omitNothing(this.title),
      description: omitNothing(this.description),
      example: omitNothing(this.example)
    }
  }
}
