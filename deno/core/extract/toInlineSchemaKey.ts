import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toJsonPointer } from '@/types/JsonPointer.ts'
import { fromModelKey, toModelName } from '@/helpers/refFns.ts'
import { camelCase, capitalize } from '@/helpers/strings.ts'
import { DEFAULT_ENDPOINT_INFIX, toEndpointNameOf } from '@/helpers/naming.ts'
import { method as methodSchema } from '@/types/Method.ts'
import { toPrimaryResponseCodeOf } from '@/oas/response/toPrimaryResponseCode.ts'
import { isAnyMediaType, isJsonMediaType, toMediaTypeEssence } from '@/oas/mediaType/jsonMediaType.ts'
import * as v from 'valibot'

export type ToInlineSchemaKeyArgs = {
  /** The steps to the schema from the root of the document, each as a string. */
  segments: readonly string[]
  /** The document, to read which response is the primary one, which media type a body is read from, and the name of a parameter. */
  document: unknown
  /** The text between the verb and the path in the name of an operation. */
  infix?: string
  /**
   * Gives the key of the schema that this one is below, or is: the body, the
   * response or the parameter. `wanted` is the key from its place, and `root`
   * is its pointer. The caller gives another key when `wanted` is taken, so
   * each schema below has the key that the one above gets.
   */
  toRootKey?: (root: RootKey) => string
}

/** The schema that an inline schema is below, or is. */
export type RootKey = {
  /** The key that its place gives. */
  wanted: string
  /** Its pointer in the document. */
  root: string
}

type Place = Required<Omit<ToInlineSchemaKeyArgs, 'toRootKey'>>

/** A place, the name of what holds it, and the index of the first step below what holds it. */
type Below = Place & { base: string; at: number }

/** The value at `segments` in `document`, or `undefined`. */
const toValueAt = (document: unknown, segments: readonly string[]): unknown =>
  segments.reduce<unknown>((at, segment) => {
    if (Array.isArray(at)) {
      return at[Number(segment)]
    }

    return isPlainObject(at) && Object.hasOwn(at, segment) ? at[segment] : undefined
  }, document)

/** The keys of the object at `segments` in `document`, or none. */
const toKeysAt = (document: unknown, segments: readonly string[]): string[] => {
  const value = toValueAt(document, segments)

  return isPlainObject(value) ? Object.keys(value) : []
}

const toPascal = (text: string): string => capitalize(camelCase(text))

/**
 * The steps without the index of a member of `allOf`. The parser merges the
 * members before it reads them, so it has no index for what a member holds.
 */
const withoutMemberIndexes = (segments: readonly string[]): string[] =>
  segments.filter((segment, index) => !(segments[index - 1] === 'allOf' && /^\d+$/.test(segment)))

/**
 * The media type that keeps the plain key when a body has two or more:
 * `application/json`, then one that is JSON, then `*\/*`, then the first.
 */
const toChosenMediaType = (mediaTypes: string[]): string | undefined =>
  mediaTypes.find(mediaType => mediaType === 'application/json') ??
  mediaTypes.find(isJsonMediaType) ??
  mediaTypes.find(isAnyMediaType) ??
  mediaTypes[0]

/** The word for a media type that is not the chosen one. `*\/*` has no letters, so it is `Any`. */
const toMediaWord = (mediaType: string): string => toPascal(toMediaTypeEssence(mediaType)) || 'Any'

/** The word for what a media type holds: nothing for `schema`, `Item` for the 3.2 `itemSchema`. */
const toHeldWord = (held: string | undefined): string | undefined =>
  held === 'schema' ? '' : held === 'itemSchema' ? 'Item' : undefined

/**
 * `…/content/{mediaType}/schema` or `…/itemSchema`: the base, the media
 * type when it is not the chosen one, and `Item` for an `itemSchema`.
 */
const toContentName = ({ segments, document, base, at }: Below): string[] | undefined => {
  const [content, mediaType, held] = segments.slice(at)
  const heldWord = toHeldWord(held)

  if (content !== 'content' || mediaType === undefined || heldWord === undefined) {
    return undefined
  }

  const chosen = toChosenMediaType(toKeysAt(document, segments.slice(0, at + 1)))
  const media = mediaType === chosen ? '' : toMediaWord(mediaType)

  return [`${base}${media}${heldWord}`, ...segments.slice(at + 3)]
}

/** `…/schema` or `…/content/{mediaType}/schema`: what a parameter and a header hold. */
const toSchemaName = (below: Below): string[] | undefined =>
  below.segments[below.at] === 'schema'
    ? [below.base, ...below.segments.slice(below.at + 1)]
    : toContentName(below)

/** `…/headers/{name}/…`: the base, the name of the header and `Header`. */
const toHeaderName = (below: Below): string[] | undefined => {
  const [headers, name] = below.segments.slice(below.at)

  return headers === 'headers' && name !== undefined
    ? toSchemaName({ ...below, base: `${below.base}${toPascal(name)}Header`, at: below.at + 2 })
    : undefined
}

/** `…/parameters/{index}/…`: the base, the name of the parameter and `Param`. */
const toParameterName = (below: Below): string[] | undefined => {
  const [parameters, index] = below.segments.slice(below.at)

  if (parameters !== 'parameters' || index === undefined) {
    return undefined
  }

  const parameter = toValueAt(below.document, below.segments.slice(0, below.at + 2))
  const name = isPlainObject(parameter) && typeof parameter.name === 'string' ? parameter.name : index

  return toSchemaName({ ...below, base: `${below.base}${toPascal(name)}Param`, at: below.at + 2 })
}

/** `…/responses/{code}/…`: the base, the code when it is not the primary one, and `Response`. */
const toResponseName = (below: Below): string[] | undefined => {
  const [responses, code] = below.segments.slice(below.at)

  if (responses !== 'responses' || code === undefined) {
    return undefined
  }

  const primary = toPrimaryResponseCodeOf(toKeysAt(below.document, below.segments.slice(0, below.at + 1)))
  const inResponse = {
    ...below,
    base: `${below.base}${code === primary ? '' : capitalize(code)}Response`,
    at: below.at + 2
  }

  return toContentName(inResponse) ?? toHeaderName(inResponse)
}

/** A schema of an operation: of its body, of a response or of a parameter. */
const toOperationName = (place: Place): string[] | undefined => {
  const [paths, path, method, part] = place.segments

  if (paths !== 'paths' || path === undefined || !v.is(methodSchema, method)) {
    return undefined
  }

  const base = capitalize(toEndpointNameOf({ method, path, infix: place.infix }))

  return part === 'requestBody'
    ? toContentName({ ...place, base: `${base}Body`, at: 4 })
    : (toResponseName({ ...place, base, at: 3 }) ?? toParameterName({ ...place, base, at: 3 }))
}

/** A schema of a parameter of a path item: the infix and the path, in place of an endpoint name. */
const toPathItemName = (place: Place): string[] | undefined => {
  const [paths, path] = place.segments

  return paths === 'paths' && path !== undefined
    ? toParameterName({ ...place, base: toPascal(`${place.infix}${path}`), at: 2 })
    : undefined
}

/** A schema below a component: the key of the component, what kind it is, and the steps below it. */
const toComponentName = (place: Place): string[] | undefined => {
  const [components, kind, key] = place.segments

  if (components !== 'components' || key === undefined) {
    return undefined
  }

  const below = { ...place, at: 3 }

  switch (kind) {
    case 'schemas':
      return place.segments.length > 3 ? place.segments.slice(2) : undefined
    case 'parameters':
      return toSchemaName({ ...below, base: `${key}Param` })
    case 'headers':
      return toSchemaName({ ...below, base: `${key}Header` })
    case 'requestBodies':
      return toContentName({ ...below, base: `${key}Body` })
    case 'responses':
      return toContentName({ ...below, base: `${key}Response` }) ?? toHeaderName({ ...below, base: `${key}Response` })
    default:
      return undefined
  }
}

/** The steps below a schema, as `toModelName` joins them. */
const toKeyBelow = (steps: string[]): string =>
  toModelName(fromModelKey(toJsonPointer(['components', 'schemas', 'X', ...steps]))).slice('X_'.length)

/**
 * The key that an inline schema gets in `components.schemas`, from its
 * place in the document. `extractInlineSchemas` and the parser both call
 * this, so one schema has one key.
 *
 * | Place | Key |
 * | --- | --- |
 * | The body of an operation | `CreateApiUsersBody` |
 * | A response of an operation | `CreateApiUsersResponse`, `CreateApiUsers404Response` |
 * | A parameter of an operation | `ListApiUsersStatusParam` |
 * | A parameter of a path item | `ApiUsersIdStatusParam` |
 * | A header of a response | `ListApiUsersResponseXRateLimitHeader` |
 * | `components.parameters.Filter` | `FilterParam` |
 * | `components.headers.RateLimit` | `RateLimitHeader` |
 * | `components.requestBodies.User` | `UserBody` |
 * | `components.responses.NotFound` | `NotFoundResponse` |
 *
 * A schema below another has the key of that one and its steps, as
 * `toModelName` joins them. A place that is none of these has its whole
 * pointer.
 */
export const toInlineSchemaKey = ({
  segments,
  document,
  infix = DEFAULT_ENDPOINT_INFIX,
  toRootKey = ({ wanted }) => wanted
}: ToInlineSchemaKeyArgs): string => {
  const place = { segments: withoutMemberIndexes(segments), document, infix }
  const name = toOperationName(place) ?? toPathItemName(place) ?? toComponentName(place)

  if (name === undefined) {
    return toModelName(fromModelKey(toJsonPointer(place.segments)))
  }

  const [wanted, ...steps] = name
  const [first, second] = place.segments
  // A component schema has its own key. Each other root gets the key that the caller gives.
  const base =
    first === 'components' && second === 'schemas'
      ? wanted
      : toRootKey({ wanted, root: toJsonPointer(place.segments.slice(0, place.segments.length - steps.length)) })

  // The key of a schema that is itself extracted has `_` in it
  // (`Pet_properties_owner`). It is kept as it is, so a schema below it has
  // the key that it has when the schema above is still inline.
  return /^\w+$/.test(base) && steps.length > 0
    ? `${capitalize(base)}_${toKeyBelow(steps)}`
    : toModelName(fromModelKey(toJsonPointer(['components', 'schemas', ...name])))
}
