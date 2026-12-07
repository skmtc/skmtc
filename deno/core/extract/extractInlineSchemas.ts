import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toJsonPointer } from '@/types/JsonPointer.ts'
import { fromModelKey, toModelName } from '@/helpers/refFns.ts'
import { camelCase, capitalize } from '@/helpers/strings.ts'
import { DEFAULT_ENDPOINT_INFIX, toEndpointNameOf } from '@/helpers/naming.ts'
import { methodValues } from '@/types/Method.ts'
import { toPrimaryResponseCodeOf } from '@/oas/response/toPrimaryResponseCode.ts'
import { isAnyMediaType, isJsonMediaType, toMediaTypeEssence } from '@/oas/mediaType/jsonMediaType.ts'
import { needsName } from '@/extract/needsName.ts'
import { inRecord, type SchemaPlace, toSchemaChildren } from '@/extract/SchemaPlace.ts'
import { type PathStep, toJsonPath } from '@/extract/toJsonPath.ts'

/** One schema that the step moved into `components.schemas`. */
export type ExtractedSchema = {
  /** Its key in `components.schemas`. */
  key: string
  /** The JSON pointer of the place it was in, in the document as given. */
  pointer: string
}

/** One action of the Overlay that the step writes. */
export type ExtractionAction =
  | { target: string; update: Record<string, unknown> }
  | { target: string; copy: string }
  | { target: string; remove: true }

/** An OpenAPI Overlay 1.1 that makes the same change to the document as given. */
export type ExtractionOverlay = {
  overlay: '1.1.0'
  info: { title: string; version: string }
  actions: ExtractionAction[]
}

export type ExtractInlineSchemasArgs = {
  /** An OpenAPI 3.0, 3.1 or 3.2 document. It is not changed. */
  document: Record<string, unknown>
  /**
   * The text between the verb and the path in the name of an operation:
   * `Api` in `CreateApiUsersBody`. The same value as the run's endpoint
   * names have.
   */
  infix?: string
}

export type ExtractInlineSchemasResult = {
  /** The document with each schema that needs a name as a component. */
  document: Record<string, unknown>
  /** The same change as an Overlay. `undefined` when the step moved nothing. */
  overlay: ExtractionOverlay | undefined
  /** The schemas the step moved, in the order it moved them. */
  extracted: ExtractedSchema[]
}

/** A place that the step starts from, with the name its schema has there. */
type Root = {
  place: SchemaPlace
  /** The key the schema of the place has, or would have, in `components.schemas`. */
  key: string
}

type VisitArgs = {
  place: SchemaPlace
  /** The steps to the place from the root of the document. */
  steps: PathStep[]
  /** The key of the root, then the steps from the root to the place. */
  name: string[]
}

/** The first of `wanted`, `wanted2`, `wanted3`, … that no component has. */
const toFreeKey = (wanted: string, taken: Set<string>, count = 2): string => {
  if (!taken.has(wanted)) {
    return wanted
  }

  const numbered = `${wanted}${count}`

  return taken.has(numbered) ? toFreeKey(wanted, taken, count + 1) : numbered
}

/**
 * The key of a schema from its name: the key of its root alone, and with
 * the steps below the root as `toModelName` joins a pointer
 * (`CreateApiUsersBody_properties_address`).
 */
const toWantedKey = (name: string[]): string =>
  toModelName(fromModelKey(toJsonPointer(['components', 'schemas', ...name])))

/** One run of the step: the components it adds and the actions that add them. */
class Extraction {
  readonly added: Record<string, unknown> = {}
  readonly extracted: ExtractedSchema[] = []
  readonly actions: ExtractionAction[] = []
  readonly #taken: Set<string>

  constructor(taken: Set<string>) {
    this.#taken = taken
  }

  /** Moves what needs a name below the place, then the schema of the place. */
  visit({ place, steps, name }: VisitArgs): void {
    const schema = place.value

    if (!isPlainObject(schema) || '$ref' in schema) {
      return
    }

    toSchemaChildren(schema).forEach(child =>
      this.visit({
        place: child,
        steps: [...steps, ...child.steps],
        name: [...name, ...child.steps.map(String)]
      })
    )

    if (place.named && needsName(schema)) {
      this.#move({ place, steps, name })
    }
  }

  #move({ place, steps, name }: VisitArgs): void {
    const key = toFreeKey(toWantedKey(name), this.#taken)
    const $ref = `#/components/schemas/${key}`
    const source = toJsonPath(steps)

    this.#taken.add(key)
    this.added[key] = place.value
    place.put({ $ref })

    this.extracted.push({ key, pointer: toJsonPointer(steps.map(String)) })
    this.actions.push(
      { target: '$', update: { components: { schemas: { [key]: {} } } } },
      { target: toJsonPath(['components', 'schemas', key]), copy: source },
      { target: `${source}.*`, remove: true },
      { target: source, update: { $ref } }
    )
  }
}

/**
 * The media type that keeps the plain key when a body has several: the one
 * `toJsonContent` reads a body from, or the first when it reads none.
 */
const toChosenMediaType = (mediaTypes: string[]): string | undefined =>
  mediaTypes.find(mediaType => mediaType === 'application/json') ??
  mediaTypes.find(isJsonMediaType) ??
  mediaTypes.find(isAnyMediaType) ??
  mediaTypes[0]

type ToContentRootsArgs = {
  /** The `content` of a request body or of a response. */
  content: unknown
  /** The steps to `content`. */
  lead: PathStep[]
  /** The key of the schema of the chosen media type. */
  key: string
}

const toContentRoots = ({ content, lead, key }: ToContentRootsArgs): Root[] => {
  if (!isPlainObject(content)) {
    return []
  }

  const chosen = toChosenMediaType(Object.keys(content))

  return Object.entries(content).flatMap(([mediaType, media]) =>
    isPlainObject(media)
      ? [
          {
            place: inRecord({ record: media, key: 'schema', lead: [...lead, mediaType] }),
            key:
              mediaType === chosen
                ? key
                : `${key}${capitalize(camelCase(toMediaTypeEssence(mediaType)))}`
          }
        ]
      : []
  )
}

type ToOperationRootsArgs = {
  operation: unknown
  /** The steps to the operation. */
  lead: PathStep[]
  /** The endpoint name of the operation, with a capital first letter. */
  endpoint: string
}

const toOperationRoots = ({ operation, lead, endpoint }: ToOperationRootsArgs): Root[] => {
  if (!isPlainObject(operation)) {
    return []
  }

  const { requestBody, responses } = operation

  const bodyRoots =
    isPlainObject(requestBody) && !('$ref' in requestBody)
      ? toContentRoots({
          content: requestBody.content,
          lead: [...lead, 'requestBody', 'content'],
          key: `${endpoint}Body`
        })
      : []

  if (!isPlainObject(responses)) {
    return bodyRoots
  }

  const primary = toPrimaryResponseCodeOf(Object.keys(responses))

  const responseRoots = Object.entries(responses).flatMap(([code, response]) =>
    isPlainObject(response) && !('$ref' in response)
      ? toContentRoots({
          content: response.content,
          lead: [...lead, 'responses', code, 'content'],
          key: code === primary ? `${endpoint}Response` : `${endpoint}${capitalize(code)}Response`
        })
      : []
  )

  return [...bodyRoots, ...responseRoots]
}

const toPathRoots = (document: Record<string, unknown>, infix: string): Root[] => {
  const { paths } = document

  if (!isPlainObject(paths)) {
    return []
  }

  return Object.entries(paths).flatMap(([path, pathItem]) =>
    isPlainObject(pathItem)
      ? methodValues.flatMap(method =>
          toOperationRoots({
            operation: pathItem[method],
            lead: ['paths', path, method],
            endpoint: capitalize(toEndpointNameOf({ method, path, infix }))
          })
        )
      : []
  )
}

/** The schemas of `components.schemas`, or `undefined` when the document has none. */
const toComponentSchemas = (document: Record<string, unknown>): Record<string, unknown> | undefined => {
  const { components } = document

  return isPlainObject(components) && isPlainObject(components.schemas) ? components.schemas : undefined
}

/** Each component is a root that stays where it is: `named` is `false`. */
const toComponentRoots = (schemas: Record<string, unknown> | undefined): Root[] =>
  schemas === undefined
    ? []
    : Object.keys(schemas).map(key => ({
        place: inRecord({ record: schemas, key, lead: ['components', 'schemas'], named: false }),
        key
      }))

/**
 * Moves each inline schema that needs a name into `components.schemas`, and
 * puts a `$ref` to it in its place. After the step, a generator gets such a
 * schema as a model with a ref, as it gets a component that the author of
 * the document wrote.
 *
 * What the step reads: the schema of each media type of the request body and
 * of the responses of each operation in `paths`, and each schema in
 * `components.schemas`, with the schemas below them. A request body or a
 * response that is a `$ref` stays as it is. See {@link needsName} for which
 * schemas move.
 *
 * The key of a schema of an operation is the endpoint name
 * ({@link toEndpointNameOf}) and `Body` or `Response`:
 * `CreateApiUsersBody`. The response is that of the primary success code;
 * another response has its code (`CreateApiUsers404Response`), and a second
 * media type has its name (`CreateApiUsersBodyMultipartFormData`). A schema
 * below another has the key of that one and its steps, as `toModelName`
 * joins them: `CreateApiUsersBody_properties_address`. A key that a
 * component has already gets a counter, in the order of the document: the
 * operations of `paths`, then `components.schemas`.
 *
 * The step is the same for the same document, and a document that it has
 * read gives itself back.
 */
export const extractInlineSchemas = ({
  document,
  infix = DEFAULT_ENDPOINT_INFIX
}: ExtractInlineSchemasArgs): ExtractInlineSchemasResult => {
  const result = structuredClone(document)
  const schemas = toComponentSchemas(result)
  const extraction = new Extraction(new Set(Object.keys(schemas ?? {})))

  const roots = [...toPathRoots(result, infix), ...toComponentRoots(schemas)]

  roots.forEach(({ place, key }) => extraction.visit({ place, steps: place.steps, name: [key] }))

  if (extraction.extracted.length === 0) {
    return { document: result, overlay: undefined, extracted: [] }
  }

  const components = isPlainObject(result.components) ? result.components : {}

  result.components = { ...components, schemas: { ...schemas, ...extraction.added } }

  return {
    document: result,
    overlay: {
      overlay: '1.1.0',
      info: { title: 'Inline schemas as components', version: '1.0.0' },
      actions: extraction.actions
    },
    extracted: extraction.extracted
  }
}
