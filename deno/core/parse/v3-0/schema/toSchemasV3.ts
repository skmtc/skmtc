import { nothing, Present } from '@/dsl/Nothing.ts'
import { toRefV31 } from '@/parse/v3-0/ref/toRefV31.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { isRef } from '@/helpers/refFns.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { toArray } from '@/parse/v3-0/array/toArray.ts'
import { toObject } from '../object/toObject.ts'
import { toInteger } from '../integer/toInteger.ts'
import { toNumber } from '../number/toNumber.ts'
import { toBoolean } from '../boolean/toBoolean.ts'
import { toString } from '../string/toString.ts'
import { toUnknown } from '../unknown/toUnknown.ts'
import { toUnion } from '../union/toUnion.ts'
import { toIntersection } from '@/parse/v3-0/intersection/toIntersection.ts'
import { toIntersectionParts, toSiteIntersection } from '@/parse/keptIntersection.ts'
import { withCollapsedExamples } from '@/parse/mergedExamples.ts'
import { toGetRef } from '@/helpers/refFns.ts'
import { toSiblingKeywords } from '@/parse/toSiblingKeywords.ts'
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
import { mergeUnion } from '../_merge-all-of/merge-union.ts'
import { toMemberList, toPlacedMembers } from '@/parse/unionMemberSteps.ts'
import { isNullOnly } from '../_merge-all-of/nullable-merge.ts'
import { tryParseAt } from '@/context/tryParseAt.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { setOwn } from '@/helpers/ownKeys.ts'
import { readOnce } from '@/parse/recursiveMerge.ts'
/**
 * `schema` without the members of its `oneOf` or `anyOf` that are 3.0's way to
 * write null (`{ nullable: true, enum: [null] }`, which Cloudflare writes
 * with `type: object` too), and nullable when it had one, as the 3.1 parser
 * folds `{ type: 'null' }` (`partitionNullMember`). A union of null only is
 * left as it is. Each member that stays keeps the index that it has in the
 * document.
 */
const withoutNullMembers = (schema: OpenAPIV3.SchemaObject, groupType: 'oneOf' | 'anyOf'): OpenAPIV3.SchemaObject => {
  const members = toPlacedMembers(schema[groupType] ?? [])
  const nonNull = members.filter(({ member }) => isRef(member) || !isNullOnly(member))

  return nonNull.length === 0 || nonNull.length === members.length
    ? schema
    : { ...schema, [groupType]: toMemberList(nonNull), nullable: true }
}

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
      setOwn(output, key, value)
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
 * Collapse a single-member `oneOf`/`anyOf` into its surviving member.
 *
 * The wrapper's sibling keywords must ride into the member rather than
 * being discarded. The critical one is `nullable`: down-convert's
 * `convertNullableOneOfAnyOf` rewrites the 3.1 idiom
 * `oneOf:[{type:'string'},{type:'null'}]` ("string or null") into
 * `oneOf:[{type:'string'}]` + a hoisted `nullable:true` on the wrapper.
 * The old short-circuit re-dispatched `members[0]` alone, dropping the
 * wrapper (`...value`) and silently turning `string | null` back into a
 * non-nullable `string`. `description`/`title`/`readOnly`/... ride along
 * the same way.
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

  // The examples follow the rule of an `allOf` merge: the keywords beside the member are the other schema.
  const merged = withCollapsedExamples({ place: value, member, merged: { ...value, ...member } })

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
  const { nullable, readOnly, writeOnly, ...keywords } = value
  const siblings = isEmpty(keywords)
    ? undefined
    : toSiblingKeywords({
        keywords,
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

/**
 * Parses one OpenAPI 3.0 schema, for the tests of a generator. A `$ref` gives
 * an {@link OasRef}. In a run, the schemas are already parsed.
 *
 * Give it only OpenAPI 3.0 schemas. It does not read a `type` that is an
 * array, such as the OpenAPI 3.1 `type: ['string', 'null']`. The result is
 * usually an {@link OasUnknown}. If another keyword, such as `format`, `enum`
 * or `properties`, shows the type, the result has that type and loses `null`.
 * With `allOf`, `oneOf` or `anyOf`, it can throw.
 *
 * @throws {Error} When it cannot parse the schema. For example, a schema has
 * `not`, and `parse.not` is `strict`, which is the default.
 */
export const toSchemaV3 = ({ schema, stackTrail, context }: ToSchemaV3Args): OasSchema | OasRef<'schema'> =>
  readOnce({ schema, stackTrail, context, read: () => readSchema({ schema, stackTrail, context }) })

const readSchema = ({ schema, stackTrail, context }: ToSchemaV3Args): OasSchema | OasRef<'schema'> => {
  if (isRef(schema)) {
    return toRefV31({ ref: schema, refType: 'schema', stackTrail, context })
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
      context.withStackTrail(
        notTrail,
        () => new Present(new OasUnknown({ title: nothing, description: nothing, example: nothing }, context))
      )
    )

    return parsed
  }

  if ('allOf' in schema && Array.isArray(schema.allOf)) {
    return stackTrail.trace('allOf', st => {
      // A single-member allOf collapses to its sole member — the value must
      // satisfy exactly that one schema. When the member is a `$ref`, keep it
      // LAZY (as an OasRef) rather than resolving + merging its target: a
      // `{ allOf: [{$ref: self}], nullable: true }` (a nullable reference
      // written as a one-member allOf — common in real specs) is
      // self-referential, and eagerly resolving it would not terminate. The
      // ref resolves at use time like every other ref. This mirrors the
      // single-member oneOf/anyOf handling below.
      const { allOf, ...value } = schema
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
        schema,
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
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

  if ('oneOf' in schema && Array.isArray(schema.oneOf)) {
    return stackTrail.trace('oneOf', st => {
      const system = toAllOfSystem(context)
      const merged = mergeUnion({
        // A null member makes the union nullable: `oneOf: [$ref, null]` is a nullable reference.
        schema: withoutNullMembers(schema, 'oneOf'),
        // A member's own `allOf`, or a member merged with the keywords beside
        // the `oneOf`, is merged here, so it follows `allOfMember` too.
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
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
        // A 3.1 nullable reference `oneOf:[{$ref},{type:null}]` down-converts
        // to a single `$ref` member + a hoisted `nullable:true`. Nullability
        // here is a *use-site* property — the same refName may be referenced
        // nullable at one site and not another — so it rides the OasRef node
        // itself, NOT the shared referent and NOT a synthetic union.
        // Generators read `ref.nullable` (`'nullable' in schema ?
        // schema.nullable`) and render `Foo | null`; `ModelDriver` builds the
        // un-nullable shared `Foo` from the refName. See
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
    // Under `parse.anyOf: unknown`, as Cloudflare's `cf` reads it, an `anyOf`
    // of two or more members is any value: the schema parses with its other
    // keywords, so the properties next to it stay, without the members.
    if (isUnknownAnyOf({ members: schema.anyOf, setting: context.system?.anyOf, getRef: toGetRef(context.documentObject) })) {
      logUnknownAnyOf({ stackTrail, parent: schema, context })

      const keywords = withoutUnknownAnyOf({
        schema,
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
      if (schema['x-expansionResources'] && Array.isArray(schema.anyOf)) {
        const { anyOf, ...value } = schema
        return toUnion({ value, members: anyOf, parentType: 'anyOf', stackTrail: st, context })
      }

      const system = toAllOfSystem(context)
      const merged = mergeUnion({
        schema: withoutNullMembers(schema, 'anyOf'),
        // As for `oneOf`: what is merged here follows `allOfMember`.
        getRef: toGetRef(context.documentObject, error =>
          context.toDanglingAllOfMember({ error, stackTrail })
        ),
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

  // Otherwise cases
  if (possibleObject(schema)) {
    // 3.0 requires `type`, so its absence is a real (if benign) deviation —
    // recorded at `debug` rather than `warning`: `properties` makes the
    // intent unambiguous and inferring `object` is reliable, so it is noise
    // in the default view but worth keeping in the record. (The v3-1 parser
    // is silent here — type-less is valid in 3.1.)
    context.logIssueNoKey({
      level: 'debug',
      message: 'Object has "properties" property, but is missing type="object" property',
      parent: schema,
      stackTrail,
      type: 'MISSING_OBJECT_TYPE'
    })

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
