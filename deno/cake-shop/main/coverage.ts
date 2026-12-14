type Version = '3.0' | '3.1' | '3.2'

type Node = {
  /** The keys from the root of the document to the object. */
  path: string[]
  value: Record<string, unknown>
}

/** One part of OpenAPI that Skmtc supports, and how to see that a document has it. */
export type Feature = {
  id: string
  area: 'schemas' | 'operations' | 'document'
  title: string
  /** The versions of Main that have the feature. */
  versions: Version[]
  /** Whether a document has the feature. `nodes` is each object of the document. */
  has: (nodes: Node[]) => boolean
}

const ALL: Version[] = ['3.0', '3.1', '3.2']
const FROM_3_1: Version[] = ['3.1', '3.2']
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Each object of a document, with its path. */
export const toNodes = (value: unknown, path: string[] = []): Node[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => toNodes(item, [...path, String(index)]))
  }

  if (!isRecord(value)) {
    return []
  }

  const below = Object.entries(value).flatMap(([key, child]) => toNodes(child, [...path, key]))

  return [{ path, value }, ...below]
}

const some = (test: (node: Node) => boolean) => (nodes: Node[]) => nodes.some(test)

const has = (key: string) => some(({ value }) => key in value)

const is = (key: string, expected: unknown) => some(({ value }) => value[key] === expected)

const oneOf = (key: string, expected: unknown[]) =>
  some(({ value }) => expected.includes(value[key]))

/** An operation is an object below a method of a path or of a webhook. */
const isOperation = ({ path }: Node) =>
  path.length === 3 && (path[0] === 'paths' || path[0] === 'webhooks') && METHODS.includes(path[2])

const operation = (test: (value: Record<string, unknown>) => boolean) =>
  some(node => isOperation(node) && test(node.value))

const method = (name: string) =>
  some(node => isOperation(node) && node.path[0] === 'paths' && node.path[2] === name)

/**
 * A parameter is an item of a `parameters` list, or a component parameter. An
 * `apiKey` security scheme has `in` and `name` too, and it is not a parameter.
 */
const isParameter = ({ path }: Node) => path.at(-2) === 'parameters' && path.at(-3) !== 'properties'

const parameterIn = (place: string) =>
  some(node => isParameter(node) && node.value.in === place && typeof node.value.name === 'string')

const mediaType = (name: string) =>
  some(({ path }) => path.at(-2) === 'content' && path.at(-1) === name)

const response = (status: string) =>
  some(({ path }) => path.at(-2) === 'responses' && path.at(-1) === status)

const securityScheme = (type: string) =>
  some(({ path, value }) => path.at(-2) === 'securitySchemes' && value.type === type)

const isSchemaList = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every(isRecord)

/**
 * The parts of OpenAPI that Skmtc supports. Cake Shop Main has each one, in
 * each version that can say it: `coverage.test.ts` fails when Main loses one.
 * Core parses Main with no issue (`core/parse/cakeShopMain.test.ts`), and
 * the parse result has each feature (`core/parse/cakeShopCoverage.test.ts`).
 */
export const features: Feature[] = [
  {
    id: 'string-format',
    area: 'schemas',
    title: 'A string with a format',
    versions: ALL,
    has: oneOf('format', ['uuid', 'date', 'date-time', 'email', 'uri'])
  },
  {
    id: 'string-limits',
    area: 'schemas',
    title: 'A string with a length and a pattern',
    versions: ALL,
    has: nodes => has('maxLength')(nodes) && has('pattern')(nodes)
  },
  {
    id: 'integer',
    area: 'schemas',
    title: 'An integer, with a format',
    versions: ALL,
    has: some(({ value }) => value.type === 'integer' && value.format === 'int64')
  },
  {
    id: 'number',
    area: 'schemas',
    title: 'A number, with a format',
    versions: ALL,
    has: some(({ value }) => value.type === 'number' && value.format === 'float')
  },
  {
    id: 'number-limits',
    area: 'schemas',
    title: 'A number with a minimum and a maximum',
    versions: ALL,
    has: some(({ value }) => 'minimum' in value && 'maximum' in value)
  },
  {
    id: 'boolean',
    area: 'schemas',
    title: 'A boolean',
    versions: ALL,
    has: is('type', 'boolean')
  },
  {
    id: 'array',
    area: 'schemas',
    title: 'An array, with limits',
    versions: ALL,
    has: some(({ value }) => value.type === 'array' && isRecord(value.items) && 'maxItems' in value)
  },
  {
    id: 'unique-items',
    area: 'schemas',
    title: 'An array of unique items',
    versions: ALL,
    has: is('uniqueItems', true)
  },
  {
    id: 'nested-object',
    area: 'schemas',
    title: 'An object in a property of an object',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.at(-2) === 'properties' &&
        path.at(-4) === 'schemas' &&
        value.type === 'object' &&
        isRecord(value.properties)
    )
  },
  {
    id: 'required',
    area: 'schemas',
    title: 'Required and optional properties',
    versions: ALL,
    has: some(
      ({ value }) =>
        Array.isArray(value.required) &&
        isRecord(value.properties) &&
        value.required.length < Object.keys(value.properties).length
    )
  },
  {
    id: 'string-enum',
    area: 'schemas',
    title: 'An enum of strings',
    versions: ALL,
    has: some(
      ({ value }) => value.type === 'string' && Array.isArray(value.enum) && value.enum.length > 1
    )
  },
  {
    id: 'integer-enum',
    area: 'schemas',
    title: 'An enum of integers',
    versions: ALL,
    has: some(({ value }) => value.type === 'integer' && Array.isArray(value.enum))
  },
  {
    id: 'const',
    area: 'schemas',
    title: 'One fixed value',
    versions: FROM_3_1,
    has: has('const')
  },
  {
    id: 'single-value-enum',
    area: 'schemas',
    title: 'An enum of one value',
    versions: ['3.0'],
    has: some(({ value }) => Array.isArray(value.enum) && value.enum.length === 1)
  },
  {
    id: 'nullable',
    area: 'schemas',
    title: 'A value or null, with `nullable`',
    versions: ['3.0'],
    has: is('nullable', true)
  },
  {
    id: 'null-type',
    area: 'schemas',
    title: 'A value or null, with the type `null`',
    versions: FROM_3_1,
    has: some(({ value }) => Array.isArray(value.type) && value.type.includes('null'))
  },
  {
    id: 'default',
    area: 'schemas',
    title: 'A default',
    versions: ALL,
    has: some(({ value }) => 'default' in value && typeof value.type === 'string')
  },
  {
    id: 'read-only',
    area: 'schemas',
    title: 'A property that only responses have',
    versions: ALL,
    has: is('readOnly', true)
  },
  {
    id: 'write-only',
    area: 'schemas',
    title: 'A property that only requests have',
    versions: ALL,
    has: is('writeOnly', true)
  },
  {
    id: 'deprecated-property',
    area: 'schemas',
    title: 'A deprecated property',
    versions: ALL,
    has: some(({ path, value }) => value.deprecated === true && path.at(-2) === 'properties')
  },
  {
    id: 'map',
    area: 'schemas',
    title: 'A map from a string to a value',
    versions: ALL,
    has: some(({ value }) => isRecord(value.additionalProperties))
  },
  {
    id: 'all-of',
    area: 'schemas',
    title: 'An `allOf` that merges a reference and an object',
    versions: ALL,
    has: some(
      ({ value }) =>
        isSchemaList(value.allOf) &&
        value.allOf.some(member => '$ref' in member) &&
        value.allOf.some(member => member.type === 'object')
    )
  },
  {
    id: 'one-of-discriminator',
    area: 'schemas',
    title: 'A `oneOf` with a discriminator and a mapping',
    versions: ALL,
    has: some(
      ({ value }) =>
        isSchemaList(value.oneOf) &&
        isRecord(value.discriminator) &&
        isRecord(value.discriminator.mapping)
    )
  },
  {
    id: 'any-of',
    area: 'schemas',
    title: 'An `anyOf` of references',
    versions: ALL,
    has: some(({ value }) => isSchemaList(value.anyOf) && value.anyOf.length > 1)
  },
  {
    id: 'self-reference',
    area: 'schemas',
    title: 'A schema that refers to itself',
    versions: ALL,
    has: nodes =>
      nodes.some(
        ({ path, value }) =>
          path.length > 3 &&
          path[0] === 'components' &&
          path[1] === 'schemas' &&
          value.$ref === `#/components/schemas/${path[2]}`
      )
  },
  {
    id: 'schema-example',
    area: 'schemas',
    title: 'An example on a schema',
    versions: ALL,
    has: some(
      ({ value }) => typeof value.type === 'string' && ('example' in value || 'examples' in value)
    )
  },
  {
    id: 'inline-schema',
    area: 'schemas',
    title: 'An object schema in a body, with no component',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.at(-1) === 'schema' && path.at(-3) === 'content' && value.type === 'object'
    )
  },

  {
    id: 'get',
    area: 'operations',
    title: 'A `get` operation',
    versions: ALL,
    has: method('get')
  },
  {
    id: 'post',
    area: 'operations',
    title: 'A `post` operation',
    versions: ALL,
    has: method('post')
  },
  {
    id: 'put',
    area: 'operations',
    title: 'A `put` operation',
    versions: ALL,
    has: method('put')
  },
  {
    id: 'patch',
    area: 'operations',
    title: 'A `patch` operation',
    versions: ALL,
    has: method('patch')
  },
  {
    id: 'delete',
    area: 'operations',
    title: 'A `delete` operation',
    versions: ALL,
    has: method('delete')
  },
  {
    id: 'query',
    area: 'operations',
    title: 'A `query` operation',
    versions: ['3.2'],
    has: method('query')
  },
  {
    id: 'path-parameter',
    area: 'operations',
    title: 'A parameter in the path',
    versions: ALL,
    has: parameterIn('path')
  },
  {
    id: 'query-parameter',
    area: 'operations',
    title: 'A parameter in the query',
    versions: ALL,
    has: parameterIn('query')
  },
  {
    id: 'header-parameter',
    area: 'operations',
    title: 'A parameter in a header',
    versions: ALL,
    has: parameterIn('header')
  },
  {
    id: 'cookie-parameter',
    area: 'operations',
    title: 'A parameter in a cookie',
    versions: ALL,
    has: parameterIn('cookie')
  },
  {
    id: 'path-item-parameter',
    area: 'operations',
    title: 'A parameter for each operation of a path',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.length === 2 && path[0] === 'paths' && Array.isArray(value.parameters)
    )
  },
  {
    id: 'parameter-style',
    area: 'operations',
    title: 'An array parameter with a style',
    versions: ALL,
    has: some(({ value }) => value.style === 'form' && value.explode === false)
  },
  {
    id: 'json-body',
    area: 'operations',
    title: 'A JSON body',
    versions: ALL,
    has: some(
      ({ value }) =>
        isRecord(value.requestBody) &&
        isRecord(value.requestBody.content) &&
        'application/json' in value.requestBody.content
    )
  },
  {
    id: 'multipart-body',
    area: 'operations',
    title: 'A multipart body with a file',
    versions: ALL,
    has: mediaType('multipart/form-data')
  },
  {
    id: 'form-body',
    area: 'operations',
    title: 'A form body',
    versions: ALL,
    has: mediaType('application/x-www-form-urlencoded')
  },
  {
    id: 'binary-response',
    area: 'operations',
    title: 'A response that is a file',
    versions: ALL,
    has: mediaType('image/png')
  },
  {
    id: 'no-content',
    area: 'operations',
    title: 'A response with no body',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.at(-2) === 'responses' && path.at(-1) === '204' && !('content' in value)
    )
  },
  {
    id: 'default-response',
    area: 'operations',
    title: 'A `default` response',
    versions: ALL,
    has: response('default')
  },
  {
    id: 'response-range',
    area: 'operations',
    title: 'A response for a range of statuses',
    versions: ALL,
    has: response('4XX')
  },
  {
    id: 'response-header',
    area: 'operations',
    title: 'A header on a response',
    versions: ALL,
    has: some(({ path, value }) => path.at(-2) === 'responses' && isRecord(value.headers))
  },
  {
    id: 'link',
    area: 'operations',
    title: 'A link from a response to an operation',
    versions: ALL,
    has: some(({ path, value }) => path.at(-2) === 'links' && typeof value.operationId === 'string')
  },
  {
    id: 'deprecated-operation',
    area: 'operations',
    title: 'A deprecated operation',
    versions: ALL,
    has: operation(value => value.deprecated === true)
  },
  {
    id: 'item-schema',
    area: 'operations',
    title: 'A stream of items',
    versions: ['3.2'],
    has: has('itemSchema')
  },
  {
    id: 'webhook',
    area: 'operations',
    title: 'A webhook',
    versions: FROM_3_1,
    has: some(({ path }) => path.length === 2 && path[0] === 'webhooks')
  },

  {
    id: 'tags',
    area: 'document',
    title: 'Tags with descriptions',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.length === 2 && path[0] === 'tags' && typeof value.description === 'string'
    )
  },
  {
    id: 'tag-parent',
    area: 'document',
    title: 'A tag in another tag',
    versions: ['3.2'],
    has: some(({ path, value }) => path[0] === 'tags' && typeof value.parent === 'string')
  },
  {
    id: 'server-variables',
    area: 'document',
    title: 'A server with variables',
    versions: ALL,
    has: some(({ path, value }) => path[0] === 'servers' && isRecord(value.variables))
  },
  {
    id: 'external-docs',
    area: 'document',
    title: 'A link to other documentation',
    versions: ALL,
    has: has('externalDocs')
  },
  {
    id: 'root-security',
    area: 'document',
    title: 'Security for each operation',
    versions: ALL,
    has: some(
      ({ path, value }) =>
        path.length === 0 && Array.isArray(value.security) && value.security.length > 0
    )
  },
  {
    id: 'no-security',
    area: 'document',
    title: 'An operation that removes the security',
    versions: ALL,
    has: operation(value => Array.isArray(value.security) && value.security.length === 0)
  },
  {
    id: 'api-key',
    area: 'document',
    title: 'An API key',
    versions: ALL,
    has: securityScheme('apiKey')
  },
  {
    id: 'http-bearer',
    area: 'document',
    title: 'A bearer token',
    versions: ALL,
    has: securityScheme('http')
  },
  {
    id: 'oauth2',
    area: 'document',
    title: 'OAuth 2 with scopes',
    versions: ALL,
    has: securityScheme('oauth2')
  },
  {
    id: 'openid-connect',
    area: 'document',
    title: 'OpenID Connect',
    versions: ALL,
    has: securityScheme('openIdConnect')
  }
]
