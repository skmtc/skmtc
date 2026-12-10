import { nothing } from '@/dsl/Nothing.ts'
import { toRefV31 } from '@/parse/v3-1/ref/toRefV31.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { isRef } from '@/helpers/refFns.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { toArray } from '@/parse/v3-1/array/toArray.ts'
import { toObject } from '../object/toObject.ts'
import { toInteger } from '../integer/toInteger.ts'
import { toNumber } from '../number/toNumber.ts'
import { toBoolean } from '../boolean/toBoolean.ts'
import { toString } from '../string/toString.ts'
import { toUnknown } from '../unknown/toUnknown.ts'
import { toUnion } from '../union/toUnion.ts'
import { toIntersection } from '@/parse/v3-1/intersection/toIntersection.ts'
import { toIntersectionParts, toSiteIntersection } from '@/parse/keptIntersection.ts'
import { toGetRef } from '@/helpers/refFns.ts'
import { toSiblingKeywords } from '@/parse/toSiblingKeywords.ts'
import { parseExamples } from '@/parse/v3-1/_helpers/parseExamples.ts'
import { logAllOfContradictions, toAllOfSystem } from '@/parse/allOfSystem.ts'
import {
  hasShapeKeyword,
  isUnknownAnyOf,
  logMergedUnknownAnyOf,
  logUnknownAnyOf,
  withoutUnknownAnyOf
} from '@/parse/anyOfSystem.ts'
import { toAdditionalPropertiesV3 } from '../object/toAdditionalPropertiesV3.ts'
import { mergeIntersection } from '../_merge-all-of/merge-intersection.ts'
import { collapseNullOnlyUnion, mergeUnion } from '../_merge-all-of/merge-union.ts'
import { toMemberList, toPlacedMembers } from '@/parse/unionMemberSteps.ts'
import { isNullOnly } from '../_merge-all-of/nullable-merge.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import {
  isNullOnlyType,
  normalizeMergeMember,
  normalizeSchemaShape
} from '@/parse/v3-1/schema/normalize-schema-shape.ts'
export type ToSchemasV3Args = {
  schemas: Record<string, OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject>
  stackTrail: StackTrail
  context: ParseContextType
}

export const toSchemasV3 = ({
  schemas,
  stackTrail,
  context
}: ToSchemasV3Args): Record<string, OasFlatSchema | OasRef<'schema'>> => {
  const output: Record<string, OasFlatSchema | OasRef<'schema'>> = {}
  const entries = Object.entries(schemas)

  for (const [key, schema] of entries) {
    const value = tryParseAt({
      stackTrail,
      key,
      context,
      type: 'INVALID_SCHEMA',
      parent: schema,
      fn: st =>
        context.extractSchema({ value: toSchemaV3({ schema: schema, stackTrail: st, context }), schema: schema, stackTrail: st })
    })
    if (value !== undefined) {
      output[key] = value
    }
  }

  return output
}

export type ToOptionalSchemasV3Args = {
  schemas: Record<string, OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject> | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toOptionalSchemasV3 = ({
  schemas,
  stackTrail,
  context
}: ToOptionalSchemasV3Args): Record<string, OasFlatSchema | OasRef<'schema'>> | undefined => {
  if (!schemas) {
    return undefined
  }

  return toSchemasV3({ schemas, stackTrail, context })
}

export type ToSchemaV3Args = {
  schema: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Remove `unevaluatedProperties` from an `allOf`/`oneOf`/`anyOf` wrapper and
 * log it as skipped. Left in place, it would be renamed to
 * `additionalProperties` when the merged or collapsed schema is dispatched
 * again with no composition keyword left.
 */
const withoutWrapperUnevaluatedProperties = ({
  schema,
  parentType,
  stackTrail,
  context
}: {
  schema: OpenAPIV3.SchemaObject
  parentType: string
  stackTrail: StackTrail
  context: ParseContextType
}): OpenAPIV3.SchemaObject => {
  if (!('unevaluatedProperties' in schema)) {
    return schema
  }

  const {
    unevaluatedProperties,
    ...rest
  }: OpenAPIV3.SchemaObject & { unevaluatedProperties?: unknown } = schema

  context.logSkippedFields({
    skipped: { unevaluatedProperties },
    parent: schema,
    parentType,
    stackTrail
  })

  return rest
}

/**
 * Is this a null-only schema member: 3.1's `type: 'null'` or `['null']`, or
 * 3.0's `{ nullable: true, enum: [null] }`?
 */
const isNullTypeSchema = (member: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject): boolean => {
  if (isRef(member)) {
    return false
  }

  // 3.0's way to write null too: `{ nullable: true, enum: [null] }`, as the 3.0 parser reads it.
  return isNullOnlyType(member.type) || isNullOnly(member)
}

/**
 * Split `oneOf`/`anyOf` members into the non-null members plus whether a
 * `{ type: 'null' }` member was present. In 3.1 that null member is how a
 * union expresses nullability (3.0 used the hoisted `nullable` keyword);
 * folding it into a flag lets the collapse/union logic stay unchanged.
 */
const partitionNullMember = (
  members: (OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject)[]
): { members: (OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject)[]; nullable: boolean } => {
  // Each member that stays keeps the index that it has in the document.
  const nonNull = toPlacedMembers(members).filter(({ member }) => !isNullTypeSchema(member))

  return { members: toMemberList(nonNull), nullable: nonNull.length !== members.length }
}

/**
 * Collapse a single-member `oneOf`/`anyOf` into its surviving member.
 *
 * The wrapper's sibling keywords must ride into the member rather than
 * being discarded. The critical one is `nullable`: the 3.1 idiom
 * `oneOf:[{type:'string'},{type:'null'}]` ("string or null") has its
 * `{type:'null'}` member folded out by `partitionNullMember` above, leaving
 * `oneOf:[{type:'string'}]` + `nullable:true` on the wrapper. Re-dispatching
 * `members[0]` alone would drop the wrapper (`...value`) and silently turn
 * `string | null` back into a non-nullable `string`.
 * `description`/`title`/`readOnly`/... ride along the same way.
 *
 * Precedence: the member is the more specific schema, so it wins direct
 * conflicts (`{ ...value, ...member }`). `nullable` is the exception — it
 * OR-ins, because a nullable wrapper makes the whole schema nullable even
 * when the member itself is not.
 *
 * A ref member only reaches here when the wrapper has no keyword. With a
 * keyword, the call site returns the reference with the keywords next to it
 * ({@link toUseSiteRef}), so the ref is returned untouched.
 */
const collapseSingleMember = (
  value: OpenAPIV3.SchemaObject,
  member: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject
): OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject => {
  if (isRef(member)) {
    return member
  }

  const merged: OpenAPIV3.SchemaObject = { ...value, ...member }

  if (value.nullable || member.nullable) {
    merged.nullable = true
  }

  return merged
}

type ToUseSiteRefArgs = {
  ref: OpenAPIV3.ReferenceObject
  /** The keywords next to the one-member `allOf`, `oneOf` or `anyOf`. */
  value: OpenAPIV3.SchemaObject
  /** The trail of the schema that holds the keywords. */
  stackTrail: StackTrail
  /** The trail of the one member. */
  memberTrail: StackTrail
  context: ParseContextType
}

/**
 * The reference that is the one member of an `allOf`, a `oneOf` or an
 * `anyOf`, with the keywords next to it. They say how this site uses the
 * reference, which stays lazy, so a self-reference still ends: `nullable`,
 * `readOnly` and `writeOnly` ride it as use-site flags, and the others are
 * read without the target's type (`siblings`). `resolve()` applies them to
 * a copy of the target at generate time; the ones its type cannot take are
 * left out there. The shared model never changes. `undefined` when there is
 * no keyword next to the member.
 */
const toUseSiteRef = ({
  ref,
  value,
  stackTrail,
  memberTrail,
  context
}: ToUseSiteRefArgs): OasRef<'schema'> | undefined => {
  const {
    nullable,
    readOnly,
    writeOnly,
    examples: unparsedExamples,
    const: constValue,
    ...keywords
  }: OpenAPIV3.SchemaObject & { examples?: unknown; const?: unknown } = value
  const examples = parseExamples({ value: unparsedExamples, parent: value, context, stackTrail })
  const siblings = isEmpty(keywords) && examples === undefined && constValue === undefined
    ? undefined
    : toSiblingKeywords({
        keywords,
        examples,
        const: constValue,
        properties: stackTrail.trace('properties', propertiesTrail =>
          toOptionalSchemasV3({ schemas: keywords.properties, stackTrail: propertiesTrail, context })
        ),
        additionalProperties: stackTrail.trace('additionalProperties', additionalTrail =>
          toAdditionalPropertiesV3({
            additionalProperties: keywords.additionalProperties,
            stackTrail: additionalTrail,
            context
          })
        ),
        stackTrail,
        context
      })

  if (!(nullable || readOnly || writeOnly || siblings)) {
    return undefined
  }

  return toRefV31({
    ref,
    refType: 'schema',
    nullable: nullable || undefined,
    readOnly: readOnly || undefined,
    writeOnly: writeOnly || undefined,
    siblings,
    stackTrail: memberTrail,
    context
  })
}

export const toSchemaV3 = ({
  schema,
  stackTrail,
  context
}: ToSchemaV3Args): OasSchema | OasRef<'schema'> => {
  if (isRef(schema)) {
    // In 3.1, as in JSON Schema 2020-12, keywords beside `$ref` apply with
    // the target: the same as an `allOf` that starts with the reference.
    const { $ref, ...keywords } = schema
    const allOf = 'allOf' in keywords ? keywords.allOf : undefined

    // An `allOf` that is not an array holds no members: reported, and the reference kept.
    if (allOf !== undefined && !Array.isArray(allOf)) {
      context.logSkippedFields({
        skipped: { allOf },
        parent: schema,
        parentType: 'ref',
        stackTrail
      })
    }

    const members = Array.isArray(allOf) ? allOf : []
    const bareRef = context.keptRefs?.copy(schema, { $ref }) ?? { $ref }

    return Object.keys(keywords).length > 0
      ? toSchemaV3({ schema: { ...keywords, allOf: [bareRef, ...members] }, stackTrail, context })
      : toRefV31({ ref: schema, refType: 'schema', stackTrail, context })
  }

  // OpenAPI `not` has no faithful TypeScript representation: a generated type
  // that ignored it would *widen* the contract (accepting shapes the schema
  // forbids). Under `skmtc.config.json` `parse.not: strict` (the default) the schema
  // is refused rather than emit a type that lies. The throw is isolated by
  // `tryParseAt` into an `INVALID_SCHEMA` issue, and consumers of this schema
  // are pruned via `removeErroredItems` (INVALID_DEPENDENCY_REF).
  //
  // Under `parse.not: unknown` the schema parses with its other keywords, and
  // its `not` is kept as an `OasUnknown` that core does not read: a generator
  // can see that the document says "not something".
  if ('not' in schema) {
    // A test's mock context may have no `system`.
    if (context.system?.not !== 'unknown') {
      throw new Error('Schema uses unsupported "not" keyword')
    }

    const { not: _not, ...keywords } = schema
    const parsed = toSchemaV3({ schema: keywords, stackTrail, context })

    // Only a one-member `allOf` of a `$ref` parses to a reference, and a
    // reference has no field for a `not`. Fail rather than lose it.
    if (parsed.isRef()) {
      throw new Error('Schema uses "not" next to a one-member allOf reference, which cannot keep it')
    }

    parsed.not = stackTrail.trace('not', notTrail =>
      context.withStackTrail(notTrail, () => new OasUnknown({ title: nothing, description: nothing, example: nothing }, context))
    )

    return parsed
  }

  const normalized = normalizeSchemaShape(schema)

  if (normalized !== schema) {
    return toSchemaV3({ schema: normalized, stackTrail, context })
  }

  if ('allOf' in schema && Array.isArray(schema.allOf)) {
    const wrapper = withoutWrapperUnevaluatedProperties({
      schema,
      parentType: 'allOf',
      stackTrail,
      context
    })

    return stackTrail.trace('allOf', st => {
      // A single-member allOf collapses to its sole member — the value must
      // satisfy exactly that one schema. When the member is a `$ref`, keep it
      // LAZY (as an OasRef) rather than resolving + merging its target: a
      // `{ allOf: [{$ref: self}], nullable: true }` (a nullable reference
      // written as a one-member allOf — common in real specs) is
      // self-referential, and eagerly resolving it would not terminate. The
      // ref resolves at use time like every other ref. Mirrors the
      // single-member oneOf/anyOf handling below.
      const { allOf, ...value } = wrapper
      const members = allOf ?? []

      if (members.length === 1) {
        const [member] = members

        // Keywords next to the one member say how this site uses the
        // reference, which stays lazy, so a self-reference still ends:
        // `nullable`, `readOnly` and `writeOnly` ride it as use-site flags,
        // and the others are read without the target's type (`siblings`).
        // `resolve()` applies them to a copy of the target at generate time;
        // the ones its type cannot take are left out there. The shared model
        // never changes.
        if (isRef(member)) {
          const useSite = toUseSiteRef({ ref: member, value, stackTrail, memberTrail: st, context })

          if (useSite) {
            return useSite
          }
        }

        return toSchemaV3({
          schema: collapseSingleMember(value, member),
          stackTrail: st,
          context
        })
      }

      const system = toAllOfSystem(context)
      const merged = mergeIntersection({
        schema: wrapper,
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
        normalize: normalizeMergeMember,
        system
      })

      logAllOfContradictions({ system, stackTrail, parent: schema, context })
      logMergedUnknownAnyOf({ system, stackTrail, parent: schema, context })

      const parts = system.keptRefs && toIntersectionParts(merged, system.keptRefs)

      if (parts === undefined) {
        return toSchemaV3({ schema: merged, stackTrail: st, context })
      }

      const { own, members: kept } = toSiteIntersection(parts)
      const [only] = kept

      if (kept.length > 1 || only === undefined) {
        return toIntersection({ value: own, members: kept, stackTrail: st, context })
      }

      // An intersection of one ref is that ref with the keywords beside it.
      return toSchemaV3({ schema: isEmpty(own) ? only : { ...own, allOf: [only] }, stackTrail: st, context })
    })
  }

  // A `oneOf`/`anyOf` of only null members reads as nullable, not as an
  // empty union.
  const collapsed = collapseNullOnlyUnion(schema, normalizeMergeMember)

  if (collapsed !== schema) {
    return toSchemaV3({ schema: collapsed, stackTrail, context })
  }

  if ('oneOf' in schema && Array.isArray(schema.oneOf)) {
    const wrapper = withoutWrapperUnevaluatedProperties({
      schema,
      parentType: 'oneOf',
      stackTrail,
      context
    })

    return stackTrail.trace('oneOf', st => {
      // 3.1: a `{ type: 'null' }` member makes the union nullable. Fold it
      // into a `nullable` flag the collapse/union logic already understands.
      const { members: oneOfWithoutNull, nullable: hasNullMember } = partitionNullMember(
        wrapper.oneOf ?? []
      )
      const withoutNull: OpenAPIV3.SchemaObject = hasNullMember
        ? { ...wrapper, oneOf: oneOfWithoutNull, nullable: true }
        : wrapper

      const system = toAllOfSystem(context)
      const merged = mergeUnion({
        schema: withoutNull,
        // A member's own `allOf`, or a member merged with the keywords beside
        // the `oneOf`, is merged here, so it follows `allOfMember` too.
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
        normalize: normalizeMergeMember,
        system,
        groupType: 'oneOf'
      })

      logAllOfContradictions({ system, stackTrail, parent: schema, context })
      logMergedUnknownAnyOf({ system, stackTrail, parent: schema, context })

      if (!('oneOf' in merged) || !Array.isArray(merged.oneOf)) {
        throw new Error('Missing "oneOf" array')
      }

      const { oneOf: members, ...value } = merged

      if (members.length === 0) {
        throw new Error('"oneOf" array is empty')
      }

      if (members.length === 1) {
        const [soleMember] = members
        // A 3.1 nullable reference `oneOf:[{$ref},{type:'null'}]` becomes a
        // single `$ref` member + `nullable:true` once the null member above
        // is folded out. Nullability here is a *use-site* property — the same
        // refName may be referenced nullable at one site and not another — so
        // it rides the OasRef node itself, NOT the shared referent and NOT a
        // synthetic union. Generators read `ref.nullable` and render
        // `Foo | null`; `ModelDriver` builds the un-nullable shared `Foo` from
        // the refName. See
        // notes/openapi-3.1-webhooks-and-parser-architecture.md §3.4.
        if (isRef(soleMember)) {
          // A union of one member has nothing to discriminate, so its
          // `discriminator` is no keyword of the reference.
          const { discriminator: _discriminator, ...keywords } = value
          const useSite = toUseSiteRef({ ref: soleMember, value: keywords, stackTrail, memberTrail: st, context })

          if (useSite) {
            return useSite
          }
        }

        return toSchemaV3({
          schema: collapseSingleMember(value, soleMember),
          stackTrail: st,
          context
        })
      }

      return toUnion({ value, members, parentType: 'oneOf', stackTrail: st, context })
    })
  }

  if ('anyOf' in schema && Array.isArray(schema.anyOf)) {
    const wrapper = withoutWrapperUnevaluatedProperties({
      schema,
      parentType: 'anyOf',
      stackTrail,
      context
    })

    // Under `parse.anyOf: unknown`, as Cloudflare's `cf` reads it, an `anyOf`
    // of two or more members is any value: the schema parses with its other
    // keywords, so the properties next to it stay, without the members.
    if (isUnknownAnyOf({ members: wrapper.anyOf ?? [], setting: context.system?.anyOf, getRef: toGetRef(context.documentObject) })) {
      logUnknownAnyOf({ stackTrail, parent: schema, context })

      const keywords = withoutUnknownAnyOf({
        schema: wrapper,
        setting: context.system?.anyOf,
        getRef: toGetRef(context.documentObject)
      })

      // A `default` alone is no type: the parser would guess one from it.
      return hasShapeKeyword(keywords)
        ? toSchemaV3({ schema: keywords, stackTrail, context })
        : toUnknown({ value: keywords, stackTrail, context })
    }

    return stackTrail.trace('anyOf', st => {
      // deno-lint-ignore ban-ts-comment
      // @ts-expect-error
      if (wrapper['x-expansionResources'] && Array.isArray(wrapper.anyOf)) {
        const { anyOf, ...value } = wrapper
        return toUnion({ value, members: anyOf, parentType: 'anyOf', stackTrail: st, context })
      }

      // 3.1: a `{ type: 'null' }` member makes the union nullable (mirrors
      // the oneOf branch above).
      const { members: anyOfWithoutNull, nullable: hasNullMember } = partitionNullMember(
        wrapper.anyOf ?? []
      )
      const withoutNull: OpenAPIV3.SchemaObject = hasNullMember
        ? { ...wrapper, anyOf: anyOfWithoutNull, nullable: true }
        : wrapper

      const system = toAllOfSystem(context)
      const merged = mergeUnion({
        schema: withoutNull,
        // As for `oneOf`: what is merged here follows `allOfMember`.
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
        normalize: normalizeMergeMember,
        system,
        groupType: 'anyOf'
      })

      logAllOfContradictions({ system, stackTrail, parent: schema, context })
      logMergedUnknownAnyOf({ system, stackTrail, parent: schema, context })

      if (!('anyOf' in merged) || !Array.isArray(merged.anyOf)) {
        throw new Error('Missing "anyOf" array')
      }

      const { anyOf: members, ...value } = merged

      if (members.length === 0) {
        throw new Error('"anyOf" array is empty')
      }

      if (members.length === 1) {
        const [soleMember] = members
        // See the oneOf branch: a single `$ref` carrying a hoisted `nullable`
        // sets `nullable` on the OasRef node itself.
        if (isRef(soleMember)) {
          // A union of one member has nothing to discriminate, so its
          // `discriminator` is no keyword of the reference.
          const { discriminator: _discriminator, ...keywords } = value
          const useSite = toUseSiteRef({ ref: soleMember, value: keywords, stackTrail, memberTrail: st, context })

          if (useSite) {
            return useSite
          }
        }

        return toSchemaV3({
          schema: collapseSingleMember(value, soleMember),
          stackTrail: st,
          context
        })
      }

      return toUnion({ value, members, parentType: 'anyOf', stackTrail: st, context })
    })
  }

  if ('type' in schema) {
    switch (schema.type) {
      case 'object':
        return toObject({ value: schema, stackTrail, context })
      case 'array':
        return toArray({ value: schema, stackTrail, context })
      case 'integer':
        return toInteger({ value: schema, stackTrail, context })
      case 'number':
        return toNumber({ value: schema, stackTrail, context })
      case 'boolean':
        return toBoolean({ value: schema, stackTrail, context })
      case 'string':
        return toString({ value: schema, stackTrail, context })
    }
  }

  // A `const` with no `type` says the type by its value: no warning.
  if ('const' in schema && !('type' in schema)) {
    return toConstLeaf({ schema, stackTrail, context })
  }

  // Otherwise cases
  if (possibleObject(schema)) {
    // In 3.1 `type` is optional, so a schema with `properties` and no `type`
    // is a normal, valid object schema — inferring `object` is the expected
    // reading, not a deviation, so it is silent. (The v3-0 parser keeps the
    // MISSING_OBJECT_TYPE warning: 3.0 requires `type`, so its absence there
    // is a real signal.)
    return toObject({
      value: {
        ...schema,
        type: 'object'
      },
      stackTrail,
      context
    })
  }

  if (possibleArray(schema)) {
    context.logIssueNoKey({
      level: 'warning',
      message: 'Object has "items" property, but is missing type="array" property',
      parent: schema,
      stackTrail,
      type: 'MISSING_ARRAY_TYPE'
    })

    return toArray({
      value: {
        ...schema,
        type: 'array'
        // Adding cast here since {} is a valid value for items
      } as OpenAPIV3.ArraySchemaObject,
      stackTrail,
      context
    })
  }

  if (possibleBoolean(schema)) {
    context.logIssueNoKey({
      level: 'warning',
      message:
        'Object has a boolean "default" or "example" property, but is missing type="boolean" property',
      parent: schema,
      stackTrail,
      type: 'MISSING_BOOLEAN_TYPE'
    })

    return toBoolean({
      value: {
        ...schema,
        type: 'boolean'
      },
      stackTrail,
      context
    })
  }

  if (possibleString(schema)) {
    context.logIssueNoKey({
      level: 'warning',
      message:
        'Object has a string "default" or "example" property, but is missing type="string" property',
      parent: schema,
      stackTrail,
      type: 'MISSING_STRING_TYPE'
    })

    return toString({
      value: {
        ...schema,
        type: 'string'
      },
      stackTrail,
      context
    })
  }

  return toUnknown({ value: schema, stackTrail, context })
}

/**
 * The leaf of a schema with a `const` and no `type`, by the value: a string,
 * a boolean, an integer or another number. `null`, an object and an array
 * give an `OasUnknown` that holds the `const`.
 */
const toConstLeaf = ({ schema, stackTrail, context }: ToSchemaV3Args & { schema: OpenAPIV3.SchemaObject }): OasSchema => {
  const { const: constValue }: OpenAPIV3.SchemaObject & { const?: unknown } = schema

  if (typeof constValue === 'string') {
    return toString({ value: { ...schema, type: 'string' }, stackTrail, context })
  }

  if (typeof constValue === 'boolean') {
    return toBoolean({ value: { ...schema, type: 'boolean' }, stackTrail, context })
  }

  if (Number.isInteger(constValue)) {
    return toInteger({ value: { ...schema, type: 'integer' }, stackTrail, context })
  }

  if (typeof constValue === 'number') {
    return toNumber({ value: { ...schema, type: 'number' }, stackTrail, context })
  }

  return toUnknown({ value: schema, stackTrail, context })
}

const possibleString = (value: unknown) => {
  return (
    value &&
    typeof value === 'object' &&
    (('default' in value && typeof value.default === 'string') ||
      ('example' in value && typeof value.example === 'string') ||
      ('enum' in value &&
        Array.isArray(value.enum) &&
        value.enum.every(item => typeof item === 'string')) ||
      ('format' in value &&
        typeof value.format === 'string' &&
        ['date', 'date-time', 'binary', 'byte'].includes(value.format)))
  )
}

const possibleBoolean = (value: unknown) => {
  return (
    value &&
    typeof value === 'object' &&
    (('default' in value && typeof value.default === 'boolean') ||
      ('example' in value && typeof value.example === 'boolean'))
  )
}

const possibleArray = (value: unknown) => {
  return (
    value &&
    typeof value === 'object' &&
    'items' in value &&
    value.items &&
    typeof value.items === 'object' &&
    value.items
  )
}

const possibleObject = (value: unknown) => {
  return (
    value &&
    typeof value === 'object' &&
    'properties' in value &&
    typeof value.properties === 'object' &&
    value.properties
  )
}

export type ToOptionalSchemaV3Args = {
  schema: OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toOptionalSchemaV3 = ({
  schema,
  stackTrail,
  context
}: ToOptionalSchemaV3Args): OasFlatSchema | OasRef<'schema'> | undefined => {
  if (!schema) {
    return undefined
  }

  return context.extractSchema({ value: toSchemaV3({ schema: schema, stackTrail, context }), schema: schema, stackTrail: stackTrail })
}
