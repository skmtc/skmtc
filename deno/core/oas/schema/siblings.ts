import * as v from 'valibot'
import { isDeepEqual } from '@/helpers/isDeepEqual.ts'
import { toProse } from '@/helpers/toProse.ts'
import { type Maybe, Nothing, nothing, Present } from '@/dsl/Nothing.ts'
import { type JsonValue, isJsonValue } from '@/types/JsonValue.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { toWrittenAdditionalProperties, type WrittenAdditionalProperties } from '@/oas/object/writtenAdditionalProperties.ts'
import type { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { numberFormat } from '@/oas/number/number-types.ts'
import { integerFormat } from '@/oas/integer/integer-types.ts'

/**
 * The keywords next to a reference in a one-member `allOf`
 * (`{ allOf: [{ $ref }], minLength: 3, description: '…' }`), the use-site
 * flags `nullable`, `readOnly` and `writeOnly` among them: the fields a
 * reference adds at its site (`RefFields`).
 *
 * The parser reads them without knowing the target's type: the reference
 * stays lazy. Each schema class's `clone(ref)` takes the keywords its type
 * has ({@link SIBLINGS_BY_TYPE}). A value whose type depends on the target
 * (`example`, `default`, `enums`, `format`) is kept as written, and `clone`
 * takes it only when it fits. {@link toSkippedSiblings} names the keywords
 * `clone` leaves out, for a generator to log.
 *
 * Each field overrides the target's field of the same name, so a field that
 * is `nothing` (`undefined` for a flag) does not override: the target's
 * value stays. This is why `properties`,
 * `required` and `extensionFields` are each a `Maybe` here, while a schema
 * class gives them an empty default. A field that is present overrides even
 * when it is empty: `description: ''` removes the target's description.
 * `properties`, `required` and `extensionFields` merge with the target's
 * instead.
 */
export type SiblingKeywords = {
  /**
   * Use-site nullability. A `$ref` is a per-reference node: the same
   * refName may be referenced nullable at one site and non-nullable at
   * another, so nullability rides the reference, not the shared referent.
   * Set by the single-member `oneOf`/`anyOf` collapse for the 3.1
   * `oneOf:[{$ref},{type:null}]` idiom, and next to a one-member `allOf`.
   * Generators read it off the reference (`'nullable' in schema ?
   * schema.nullable`) to render `Foo | null`, while `ModelDriver` builds the
   * un-nullable shared model from the refName.
   */
  nullable: boolean | undefined
  /**
   * Use-site `readOnly`: set where a property marks a reference read-only,
   * `{ allOf: [{ $ref }], readOnly: true }` (the 3.0 idiom, as keywords next
   * to a bare `$ref` are ignored there). Like `nullable`, it rides the
   * reference: the shared model is not read-only everywhere. Read it through
   * `isReadOnly`, which also looks at what the reference points to.
   */
  readOnly: boolean | undefined
  /** Use-site `writeOnly`, as {@link readOnly}. */
  writeOnly: boolean | undefined
  /**
   * The `type` written next to the reference, merged in from the schema that
   * holds the one-member `allOf`. It must agree with the target's; the copy
   * always has the target's type. Not `type`, which on an `OasRef` is `'ref'`.
   */
  _type: Maybe<unknown>
  title: Maybe<string>
  description: Maybe<string>
  deprecated: boolean | undefined
  example: Maybe<unknown>
  /** The `examples` array next to the reference (3.1 and 3.2), every entry in document order. */
  examples: Maybe<JsonValue[]>
  default: Maybe<unknown>
  enums: Maybe<unknown[]>
  extensionFields: Maybe<Readonly<Record<string, unknown>>>
  format: Maybe<string>
  minLength: Maybe<number>
  maxLength: Maybe<number>
  pattern: Maybe<string>
  multipleOf: Maybe<number>
  minimum: Maybe<number>
  maximum: Maybe<number>
  exclusiveMinimum: boolean | undefined
  exclusiveMaximum: boolean | undefined
  minItems: Maybe<number>
  maxItems: Maybe<number>
  uniqueItems: boolean | undefined
  properties: Maybe<Readonly<Record<string, OasFlatSchema | OasRef<'schema'>>>>
  required: Maybe<readonly string[]>
  /**
   * As written, because `false` next to a reference closes a target that is
   * open. Read it through `OasRef.additionalProperties`.
   */
  additionalProperties: Maybe<WrittenAdditionalProperties>
  minProperties: Maybe<number>
  maxProperties: Maybe<number>
}

/** The keywords that code gives to a reference. A keyword that it leaves out is absent. */
export type SiblingFields = Partial<SiblingKeywords>

/** Each keyword as absent. */
const noSiblings: Readonly<SiblingKeywords> = Object.freeze({
  nullable: undefined,
  readOnly: undefined,
  writeOnly: undefined,
  _type: nothing,
  title: nothing,
  description: nothing,
  deprecated: undefined,
  example: nothing,
  examples: nothing,
  default: nothing,
  enums: nothing,
  extensionFields: nothing,
  format: nothing,
  minLength: nothing,
  maxLength: nothing,
  pattern: nothing,
  multipleOf: nothing,
  minimum: nothing,
  maximum: nothing,
  exclusiveMinimum: undefined,
  exclusiveMaximum: undefined,
  minItems: nothing,
  maxItems: nothing,
  uniqueItems: undefined,
  properties: nothing,
  required: nothing,
  additionalProperties: nothing,
  minProperties: nothing,
  maxProperties: nothing
})

/** Whether a site has the keyword: a flag that is written, or a value that is present. */
const isSet = (keyword: unknown): boolean => keyword !== undefined && !Nothing.is(keyword)

/** Whether `siblings` holds any keyword. */
export const hasSiblingKeywords = (siblings: SiblingFields): boolean => Object.values(siblings).some(isSet)

/** The siblings shared by every reference that has none. */
const emptySiblings: Readonly<SiblingFields> = Object.freeze({})

/** The keywords of `fields` that are present, which a reference stores. Other keys of `fields` are left out. */
export const toPresentSiblings = (fields: SiblingFields): Readonly<SiblingFields> => {
  const present = Object.entries(fields).filter(([key, value]) => Object.hasOwn(noSiblings, key) && isSet(value))

  return present.length === 0 ? emptySiblings : Object.fromEntries(present)
}

/** Every keyword of a site, from the ones that a reference stores. A schema copied with no reference has none. */
export const toSiblings = (present: Readonly<SiblingFields> = emptySiblings): Readonly<SiblingKeywords> => ({
  ...noSiblings,
  ...present
})

/** A keyword `clone` can apply. `_type` only has to agree. */
export type SiblingKeyword = Exclude<keyof SiblingKeywords, '_type'>

/**
 * The use-site flags, taken by every type, so they are never reported as
 * left out. A union's or unknown's copy has no `readOnly` or `writeOnly`
 * field, but the reference still answers `isReadOnly()` and
 * `isWriteOnly()` from its own flag.
 */
const FLAGS: SiblingKeyword[] = ['nullable', 'readOnly', 'writeOnly']
const DESCRIBING: SiblingKeyword[] = [...FLAGS, 'title', 'description', 'extensionFields', 'example', 'examples']
const NUMERIC: SiblingKeyword[] = [
  'deprecated',
  'default',
  'enums',
  'format',
  'multipleOf',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum'
]

/** The keywords of an object. An intersection's `clone` takes them as one more member. */
const OBJECT_KEYWORDS: SiblingKeyword[] = [
  'properties',
  'required',
  'additionalProperties',
  'minProperties',
  'maxProperties'
]

/** The keywords each schema class's `clone` takes: the fields its type has, and {@link OBJECT_KEYWORDS} for an intersection. */
export const SIBLINGS_BY_TYPE: Record<OasSchema['type'], SiblingKeyword[]> = {
  string: [...DESCRIBING, 'deprecated', 'default', 'enums', 'format', 'minLength', 'maxLength', 'pattern'],
  number: [...DESCRIBING, ...NUMERIC],
  integer: [...DESCRIBING, ...NUMERIC],
  boolean: [...DESCRIBING, 'deprecated', 'default', 'enums'],
  array: [...DESCRIBING, 'deprecated', 'default', 'enums', 'minItems', 'maxItems', 'uniqueItems'],
  object: [
    ...DESCRIBING,
    'deprecated',
    'default',
    'enums',
    ...OBJECT_KEYWORDS
  ],
  union: [...DESCRIBING, 'default'],
  intersection: [...DESCRIBING, 'deprecated', 'default', ...OBJECT_KEYWORDS],
  unknown: DESCRIBING
}

/** Every keyword `clone` can apply, for any type. */
const SIBLING_KEYWORDS: SiblingKeyword[] = [...new Set(Object.values(SIBLINGS_BY_TYPE).flat())]

/**
 * The keywords of `over` merged over those of `base`, for a reference copied
 * with what another site adds (`OasRef.clone`): a flag set on either stays
 * set, a keyword `over` sets wins, extension fields and `properties` merge,
 * and `required` names add up, as each schema class's `clone` merges them
 * into a schema.
 */
export const mergeSiblingKeywords = (base: SiblingKeywords, over: SiblingKeywords): SiblingKeywords => ({
  ...toMergedSiblingExamples(base, over),
  nullable: base.nullable || over.nullable || undefined,
  readOnly: base.readOnly || over.readOnly || undefined,
  writeOnly: base.writeOnly || over.writeOnly || undefined,
  _type: over._type.or(base._type),
  title: over.title.or(base.title),
  description: over.description.or(base.description),
  deprecated: over.deprecated ?? base.deprecated,
  default: over.default.or(base.default),
  enums: over.enums.or(base.enums),
  extensionFields: over.extensionFields
    .map(fields => ({ ...base.extensionFields.valueOr({}), ...fields }))
    .or(base.extensionFields),
  format: over.format.or(base.format),
  minLength: over.minLength.or(base.minLength),
  maxLength: over.maxLength.or(base.maxLength),
  pattern: over.pattern.or(base.pattern),
  multipleOf: over.multipleOf.or(base.multipleOf),
  minimum: over.minimum.or(base.minimum),
  maximum: over.maximum.or(base.maximum),
  exclusiveMinimum: over.exclusiveMinimum ?? base.exclusiveMinimum,
  exclusiveMaximum: over.exclusiveMaximum ?? base.exclusiveMaximum,
  minItems: over.minItems.or(base.minItems),
  maxItems: over.maxItems.or(base.maxItems),
  uniqueItems: over.uniqueItems ?? base.uniqueItems,
  properties: over.properties
    .map(properties => ({ ...base.properties.valueOr({}), ...properties }))
    .or(base.properties),
  required: over.required
    .map(names => [...new Set([...base.required.valueOr([]), ...names])])
    .or(base.required),
  additionalProperties: over.additionalProperties.or(base.additionalProperties),
  minProperties: over.minProperties.or(base.minProperties),
  maxProperties: over.maxProperties.or(base.maxProperties)
})

/**
 * The `example` and `examples` of {@link mergeSiblingKeywords}, as written.
 * The two are read as one, so the later site that has either one gives both.
 * Whether a copy of the target takes them depends on the type of the target,
 * which `resolve()` knows: it applies each site in turn ({@link toSiteExamples}).
 */
const toMergedSiblingExamples = (
  base: SiblingKeywords,
  over: SiblingKeywords
): Pick<SiblingKeywords, 'example' | 'examples'> => {
  const { example, examples } = isSet(over.example) || isSet(over.examples) ? over : base

  return { example, examples }
}

/** The keywords that change which values a site accepts, not only how it is described. */
const VALUE_KEYWORDS: SiblingKeyword[] = [
  'enums',
  'format',
  'minLength',
  'maxLength',
  'pattern',
  'multipleOf',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
  'uniqueItems',
  'properties',
  'required',
  'additionalProperties',
  'minProperties',
  'maxProperties'
]

/** Keywords that `clone` merges with `||`: `false` and absent mean the same. */
const BOOLEAN_KEYWORDS: SiblingKeyword[] = [
  'nullable',
  'readOnly',
  'writeOnly',
  'deprecated',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'uniqueItems'
]

/**
 * The value that a schema has for a keyword. An `OasArray` holds its
 * `default` as `defaultValue`. The `additionalProperties` of an object is
 * read as written, because its field gives `nothing` for `false` too.
 */
const toKeywordValue = (schema: OasSchema, keyword: SiblingKeyword): unknown => {
  if (schema.type === 'object' && keyword === 'additionalProperties') {
    return toWrittenAdditionalProperties(schema)
  }

  return Reflect.get(schema, schema.type === 'array' && keyword === 'default' ? 'defaultValue' : keyword)
}

/**
 * The keywords next to a reference that make `copy` (the target with them
 * applied) differ from `target`. A keyword the target's type does not take,
 * a flag the target already has, and a value equal to the target's change
 * nothing.
 */
const toChangedKeywords = (copy: OasSchema, target: OasSchema, siblings: SiblingKeywords): SiblingKeyword[] => {
  // An intersection takes these as a member, so it has no field to compare.
  const objectKeywords = target.type === 'intersection' ? toChangedObjectKeywords(target, siblings) : []

  return SIBLINGS_BY_TYPE[target.type].filter(keyword => {
    if (!isSet(siblings[keyword])) {
      return false
    }

    if (target.type === 'intersection' && OBJECT_KEYWORDS.includes(keyword)) {
      return objectKeywords.includes(keyword)
    }

    const applied = toKeywordValue(copy, keyword)
    const original = toKeywordValue(target, keyword)

    return BOOLEAN_KEYWORDS.includes(keyword)
      ? (applied === true) !== (original === true)
      : !isDeepEqual(applied, original)
  })
}

/** Whether the keywords next to a reference change `target` at that site. The engine behind `OasRef.resolve`. */
export const changesTarget = (copy: OasSchema, target: OasSchema, siblings: SiblingKeywords): boolean =>
  toChangedKeywords(copy, target, siblings).length > 0

/**
 * Whether the keywords next to a reference change which values `target`
 * accepts at that site (`minLength` next to a string, `properties` next to an
 * object), not only how it is described (`description`, `deprecated`,
 * `default`, `x-*`). The engine behind `OasRef.hasValueSiblings`.
 */
export const changesValues = (copy: OasSchema, target: OasSchema, siblings: SiblingKeywords): boolean =>
  toChangedKeywords(copy, target, siblings).some(keyword => VALUE_KEYWORDS.includes(keyword))

/** The examples that a site gives a copy of its target. */
export type SiteExamples<T> = {
  example: Present<T | null>
  examples: Maybe<JsonValue[]>
}

/** The keywords of a site, the check that the type of its target makes for a value, and whether the site takes `null`. */
type ToSiteExamplesArgs<T> = {
  siblings: SiblingKeywords
  check: (value: unknown) => value is T
  nullable: boolean | undefined
}

/**
 * The `example` and `examples` that `siblings` give a copy of their target,
 * for a schema class's `clone`. The two are read as one: with these, the copy
 * has none from the target. A value that does not pass `check` is left out,
 * as the parser leaves out an invalid `example` of a schema. `nothing` when
 * no value is left: the site then has no examples of its own.
 */
export const toSiteExamples = <T>({ siblings, check, nullable }: ToSiteExamplesArgs<T>): Maybe<SiteExamples<T>> => {
  const fits = (value: unknown): value is T | null => (value === null && nullable === true) || check(value)
  const examples = siblings.examples.valueOr([]).filter(entry => fits(entry))
  // The `example` as written, or the first entry of `examples` when the schema does not take it.
  const written: unknown[] = siblings.example.map(value => [value]).valueOr([])
  const candidates = [...written, ...examples].filter(fits)

  return candidates.length === 0
    ? nothing
    : new Present({
      example: new Present(candidates[0]),
      examples: examples.length === 0 ? nothing : new Present(examples)
    })
}

/** A copy of `target` with `siblings` applied, which has the examples of `target`. */
type RemoveLimitedExamplesArgs = {
  copy: OasSchema
  target: OasSchema
  siblings: SiblingKeywords
}

/**
 * Removes the examples of `target` from `copy` when the keywords of
 * `siblings` limit the values: the copy is then a new schema, and an example
 * is an example of the schema it is written on. The rule is that of an
 * `allOf` merge (`parse/mergedExamples.ts`). Only a keyword that changes the
 * copy counts ({@link changesValues}): one that the type does not take, one
 * that `clone` left out, and one with the value that `target` has limit
 * nothing. For a schema class's `clone`, when the site has no examples of its
 * own ({@link toSiteExamples}).
 */
export const removeLimitedExamples = ({ copy, target, siblings }: RemoveLimitedExamplesArgs): void => {
  const hasExamples = !target.example.isNothing() || !target.examples.isNothing()

  if (hasExamples && changesValues(copy, target, siblings)) {
    copy.example = nothing
    copy.examples = nothing
  }
}

/**
 * The keywords next to a reference that `clone` leaves out for `target`, by
 * their names in the document: one its type does not have (`minLength` next
 * to an array), a `type` that disagrees with the target's, an `example`,
 * `default`, `enum` or `format` whose value does not fit, and `examples` with
 * no entry that fits. `nullable` says
 * whether the site takes `null` among the `enum` members. The engine behind
 * `OasRef.toSkippedSiblings`.
 */
export const toSkippedSiblings = (
  target: OasSchema,
  siblings: SiblingKeywords,
  nullable: boolean | undefined
): string[] => {
  const taken = SIBLINGS_BY_TYPE[target.type]
  const fits = VALUE_CHECKS[target.type]
  const fitsSite = (item: unknown): boolean => fits(item) || (nullable === true && item === null)

  const isSkipped = (keyword: SiblingKeyword): boolean => {
    if (!isSet(siblings[keyword])) {
      return false
    }

    if (!taken.includes(keyword)) {
      return true
    }

    switch (keyword) {
      case 'example':
      case 'default':
        return !siblings[keyword].map(fits).valueOr(true)
      case 'enums':
        return !siblings.enums.map(items => items.every(fitsSite)).valueOr(true)
      case 'examples':
        // `clone` takes the entries that fit, so the keyword is left out only when none does.
        return !siblings.examples.map(items => items.some(fitsSite)).valueOr(true)
      case 'format':
        return !siblings.format.map(format => fitsFormat(target.type, format)).valueOr(true)
      default:
        return false
    }
  }

  const type = siblings._type.map(type => agrees(type, target)).valueOr(true) ? [] : ['type']
  const others = SIBLING_KEYWORDS.filter(isSkipped).map(toDocumentKeyword)

  return [...type, ...others]
}

/**
 * The {@link OBJECT_KEYWORDS} next to a reference that say something the
 * members of an intersection do not: a name none of them requires, a property
 * none of them has the same. References in the members count by their target,
 * without the keywords next to them.
 */
export const toChangedObjectKeywords = (target: OasIntersection, siblings: SiblingKeywords): SiblingKeyword[] => {
  const objects = target.toTargetParts().filter(part => part.type === 'object')
  const isSameCount = (keyword: 'minProperties' | 'maxProperties'): boolean =>
    objects.some(object => isDeepEqual(object[keyword], siblings[keyword]))

  const isUnchanged = (keyword: SiblingKeyword): boolean => {
    switch (keyword) {
      case 'required':
        return siblings.required.valueOr([]).every(name => objects.some(object => object.required.includes(name)))
      case 'properties':
        return Object.entries(siblings.properties.valueOr({})).every(([name, property]) =>
          objects.some(object => isDeepEqual(object.properties[name], property))
        )
      case 'additionalProperties':
        return objects.some(object => isDeepEqual(toWrittenAdditionalProperties(object), siblings.additionalProperties))
      case 'minProperties':
      case 'maxProperties':
        return isSameCount(keyword)
      default:
        return true
    }
  }

  return OBJECT_KEYWORDS.filter(keyword => isSet(siblings[keyword]) && !isUnchanged(keyword))
}

/**
 * A `type` next to a reference agrees with the target's when it names it, or
 * `number` for an integer. Next to a union, it agrees when every member,
 * followed through references, has that type (`type: object` next to a
 * `oneOf` of objects): leaving it out then loses nothing. Next to an
 * intersection, it agrees when one member has that type.
 */
const agrees = (type: unknown, target: OasSchema): boolean => {
  const agreed = new Set<OasSchema>()

  // A schema that leads back to itself does not agree by that, so a pass reads
  // it as `false` there. It can agree by another member, so a new pass reads
  // the schemas that agreed, until a pass finds no more of them.
  const runPass = (): boolean => {
    const before = agreed.size

    return agreesInPass({ type, target, agreed, visited: new Set() }) || (agreed.size > before && runPass())
  }

  return runPass()
}

type AgreesInPassArgs = {
  type: unknown
  target: OasSchema
  /** The schemas that agree, from this pass and the ones before. */
  agreed: Set<OasSchema>
  /** The schemas that this pass has come to. */
  visited: Set<OasSchema>
}

const agreesInPass = ({ type, target, agreed, visited }: AgreesInPassArgs): boolean => {
  if (agreed.has(target)) {
    return true
  }

  if (visited.has(target)) {
    return false
  }

  visited.add(target)

  const result = toAgreement(type, target, member => agreesInPass({ type, target: member, agreed, visited }))

  if (result) {
    agreed.add(target)
  }

  return result
}

/** {@link agrees} for one schema, with `agreesInside` for its members. */
const toAgreement = (type: unknown, target: OasSchema, agreesInside: (member: OasSchema) => boolean): boolean => {
  if (target.type === 'union') {
    try {
      return target.members.every(member => agreesInside(member.isRef() ? member.resolve() : member))
    } catch (error) {
      // A member that is a dangling reference has no known type, so it does not agree.
      if (DanglingRefError.is(error)) {
        return false
      }

      throw error
    }
  }

  if (target.type === 'intersection') {
    return target.toParts().some(agreesInside)
  }

  return type === target.type || (type === 'number' && target.type === 'integer')
}

/** Whether `format` fits a schema of `type`, as `clone` reads it: any string for a string. */
const fitsFormat = (type: OasSchema['type'], format: unknown): boolean => {
  switch (type) {
    case 'number':
      return isNumberFormat(format)
    case 'integer':
      return isIntegerFormat(format)
    default:
      return isStringValue(format)
  }
}

/** The document's name for a keyword: `enum` for `enums`. */
const toDocumentKeyword = (keyword: SiblingKeyword): string => (keyword === 'enums' ? 'enum' : keyword)

/**
 * The annotations of `target` with those of `siblings` applied: a sibling's value wins, and extension fields merge.
 * A sibling `title` or `description` is the document's own text, so it is read through `toProse` here: `''` next to
 * a reference gives `nothing`, which removes the target's text.
 */
export const toSiblingAnnotations = (target: OasSchema, siblings: SiblingKeywords) => ({
  title: isSet(siblings.title) ? siblings.title.map(toProse) : target.title,
  description: isSet(siblings.description) ? siblings.description.map(toProse) : target.description,
  extensionFields: { ...target.extensionFields, ...siblings.extensionFields.valueOr({}) }
})

/** The value checks the parser makes for `example`, `default` and each `enum` member, by type. */
export const isStringValue = (value: unknown): value is string => typeof value === 'string'
export const isNumberValue = (value: unknown): value is number => typeof value === 'number'
export const isIntegerValue = (value: unknown): value is number => Number.isInteger(value)
export const isBooleanValue = (value: unknown): value is boolean => typeof value === 'boolean'
export const isArrayValue = (value: unknown): value is unknown[] => Array.isArray(value)
export const isObjectValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** {@link isStringValue} and the others, keyed by the type they check for. A union, intersection or unknown takes any JSON value. */
export const VALUE_CHECKS: Record<OasSchema['type'], (value: unknown) => boolean> = {
  string: isStringValue,
  number: isNumberValue,
  integer: isIntegerValue,
  boolean: isBooleanValue,
  array: isArrayValue,
  object: isObjectValue,
  union: isJsonValue,
  intersection: isJsonValue,
  unknown: isJsonValue
}

/** The formats a number and an integer take. A string takes any format. */
export const isNumberFormat = (value: unknown): value is 'float' | 'double' => v.is(numberFormat, value)
export const isIntegerFormat = (value: unknown): value is 'int32' | 'int64' => v.is(integerFormat, value)

/** `value` when it passes `check`, else `nothing`: a `format` next to a reference. */
export const toFittingValue = <T>(value: Maybe<unknown>, check: (value: unknown) => value is T): Maybe<T> =>
  value.map(written => (check(written) ? new Present(written) : nothing))

/**
 * `value` when it passes `check`, or when it is `null` at a nullable site;
 * else `nothing`. For `default`. `null` is a value.
 */
export const toSiblingValue = <T>(
  value: Maybe<unknown>,
  check: (value: unknown) => value is T,
  nullable?: boolean | undefined
): Maybe<T | null> =>
  toFittingValue(value, (written): written is T | null => (written === null && nullable === true) || check(written))

/**
 * `enums` when every member passes `check`, else `nothing`. A `null` member
 * stays at a nullable site. At a site that is not nullable it does not make
 * the site nullable: it is removed and the other members stay, as `parseEnum`
 * does for a schema's own `enum`. When no other member is left, the result is
 * `nothing`, so the target keeps its own enum.
 */
export const toSiblingEnums = <T>(
  enums: Maybe<unknown[]>,
  check: (value: unknown) => value is T,
  nullable: boolean | undefined
): Maybe<(T | null)[]> =>
  enums.map(written => {
    const members = written.filter(item => nullable === true || item !== null)
    const isOnlyNull = members.length === 0 && written.length > 0
    const fits = members.every((item): item is T | null => item === null || check(item))

    return fits && !isOnlyNull ? new Present(members) : nothing
  })
