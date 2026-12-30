import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { hasSiblingKeywords, type SiblingKeywords } from '@/oas/schema/siblings.ts'
import { Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import type { JsonValue } from '@/types/JsonValue.ts'
import * as v from 'valibot'

/**
 * The checks the type parsers make (`oasStringData`, `oasNumberData`, …) on
 * the keywords that do not depend on the target's type. `default`, `enum`
 * and `example` do, so `clone` checks them once the target is known.
 */
const SIBLING_CHECKS = {
  title: v.string(),
  description: v.string(),
  deprecated: v.boolean(),
  format: v.string(),
  minLength: v.number(),
  maxLength: v.number(),
  pattern: v.string(),
  multipleOf: v.number(),
  minimum: v.number(),
  maximum: v.number(),
  // 3.1's numeric form is normalized to `minimum` plus `true` before this point.
  exclusiveMinimum: v.boolean(),
  exclusiveMaximum: v.boolean(),
  minItems: v.number(),
  maxItems: v.number(),
  uniqueItems: v.boolean(),
  required: v.array(v.string()),
  minProperties: v.number(),
  maxProperties: v.number()
}

type CheckedKeyword = keyof typeof SIBLING_CHECKS

type ToSiblingKeywordsArgs = {
  /** The keywords next to the one member, without `allOf` and the use-site flags. */
  keywords: OpenAPIV3.SchemaObject
  /**
   * The `examples` array next to the member, parsed by the 3.1 and 3.2
   * parsers, which take it out of `keywords`. The 3.0 parser leaves it in
   * `keywords`, where it is reported as a keyword no schema has.
   */
  examples?: JsonValue[]
  /** `keywords.properties`, parsed by the caller's version of the parser. */
  properties: Record<string, OasFlatSchema | OasRef<'schema'>> | undefined
  /** `keywords.additionalProperties`, parsed the same way. */
  additionalProperties: boolean | OasFlatSchema | OasRef<'schema'> | undefined
  /** The trail of the schema that holds the `allOf`. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * The keywords next to a reference in a one-member `allOf`, `oneOf` or
 * `anyOf`, read without the
 * target's type (see `SiblingKeywords`): the reference stays lazy, so the
 * target may not be parsed yet. The ones the target cannot take are left out
 * at generate time (`OasRef.toSkippedSiblings`). An extension (`x-*`) is kept, as each
 * version's `toSpecificationExtensionsV3` keeps one; a keyword that no schema
 * has here is reported. `undefined` when no keyword is left. Shared by the
 * 3.0, 3.1 and 3.2 parsers.
 */
export const toSiblingKeywords = ({
  keywords,
  examples,
  properties,
  additionalProperties,
  stackTrail,
  context
}: ToSiblingKeywordsArgs): SiblingKeywords | undefined => {
  const {
    properties: _properties,
    additionalProperties: _additionalProperties,
    type,
    title,
    description,
    deprecated,
    example,
    default: defaultValue,
    enum: enums,
    format,
    minLength,
    maxLength,
    pattern,
    multipleOf,
    minimum,
    maximum,
    exclusiveMinimum,
    exclusiveMaximum,
    minItems,
    maxItems,
    uniqueItems,
    required,
    minProperties,
    maxProperties,
    ...rest
  } = keywords

  const entries = Object.entries(rest)
  const extensionFields = Object.fromEntries(entries.filter(([key]) => key.startsWith('x-')))
  const skipped = Object.fromEntries(entries.filter(([key]) => !key.startsWith('x-')))

  if (!isEmpty(skipped)) {
    context.logSkippedFields({
      skipped,
      parent: keywords,
      parentType: 'schema:siblings',
      stackTrail
    })
  }

  if (enums !== undefined && !Array.isArray(enums)) {
    context.logIssue({
      key: 'enum',
      level: 'warning',
      message: `Removed invalid enum. Expected an array, got: ${JSON.stringify(enums)}`,
      parent: keywords,
      stackTrail,
      type: 'INVALID_ENUM'
    })
  }

  // A value the type parsers would refuse is left out, with a warning: the
  // rest of the site still parses, as a schema's other faults do.
  const checked = <Value>(key: CheckedKeyword, value: Value): Value | undefined => {
    if (value === undefined) {
      return undefined
    }

    const result = v.safeParse(SIBLING_CHECKS[key], value)

    if (result.success) {
      return value
    }

    context.logIssue({
      key,
      level: 'warning',
      message: `Removed invalid ${key} next to a reference: ${result.issues[0].message}`,
      parent: keywords,
      stackTrail,
      type: 'INVALID_SCHEMA'
    })

    return undefined
  }

  const present = <Value>(key: CheckedKeyword, value: Value | undefined): Maybe<Value> => {
    const kept = checked(key, value)

    return kept === undefined ? nothing : new Present(kept)
  }

  const siblings: SiblingKeywords = {
    nullable: undefined,
    readOnly: undefined,
    writeOnly: undefined,
    _type: Maybe.fromUndefined<unknown>(type),
    title: present('title', title),
    description: present('description', description),
    deprecated: checked('deprecated', deprecated),
    example: Maybe.fromUndefined<unknown>(example),
    examples: Maybe.fromUndefined(examples),
    default: Maybe.fromUndefined<unknown>(defaultValue),
    enums: Array.isArray(enums) ? new Present(enums) : nothing,
    extensionFields: isEmpty(extensionFields) ? nothing : new Present(extensionFields),
    format: present('format', format),
    minLength: present('minLength', minLength),
    maxLength: present('maxLength', maxLength),
    pattern: present('pattern', pattern),
    multipleOf: present('multipleOf', multipleOf),
    minimum: present('minimum', minimum),
    maximum: present('maximum', maximum),
    exclusiveMinimum: checked('exclusiveMinimum', exclusiveMinimum),
    exclusiveMaximum: checked('exclusiveMaximum', exclusiveMaximum),
    minItems: present('minItems', minItems),
    maxItems: present('maxItems', maxItems),
    uniqueItems: checked('uniqueItems', uniqueItems),
    properties: Maybe.fromUndefined(properties),
    required: present('required', required),
    additionalProperties,
    minProperties: present('minProperties', minProperties),
    maxProperties: present('maxProperties', maxProperties)
  }

  return hasSiblingKeywords(siblings) ? siblings : undefined
}
