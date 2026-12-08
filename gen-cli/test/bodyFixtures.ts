import type { OpenAPIV3 } from 'openapi-types'
import { forgeDocument } from './settingsFixtures.ts'
import { toDocumentObject } from './support.ts'

const accountId = { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } }
const databaseId = { name: 'database_id', in: 'path', required: true, schema: { type: 'string' } }
const ok = { '200': { description: 'OK' } }

/** The body of `d1 query`, in JSON and as a form. */
const querySchema = {
  type: 'object',
  required: ['sql'],
  properties: {
    sql: { type: 'string', description: 'The SQL.' },
    params: { type: 'array', items: { type: 'string' } },
  },
}

/**
 * Operations with bodies, in the `d1` group (spec R16 to R20): JSON fields,
 * two media types, multipart with a file, raw bytes, a property that clashes
 * with a parameter, and a media type the CLI cannot build.
 */
export const bodyPaths: OpenAPIV3.PathsObject = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'paths only', version: '0' },
  paths: {
    '/accounts/{account_id}/d1/database': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'create',
        summary: 'Create D1 Database',
        parameters: [accountId],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/NewDatabase' } } },
        },
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/query': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'query',
        summary: 'Query D1 Database',
        parameters: [databaseId, accountId],
        requestBody: {
          content: {
            'application/json': { schema: querySchema },
            'application/x-www-form-urlencoded': { schema: querySchema },
          },
        },
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/import': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'import',
        summary: 'Import SQL into your D1 Database',
        parameters: [accountId, databaseId],
        requestBody: {
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  file: { type: 'string', format: 'binary', description: 'The SQL file.' },
                  label: { type: 'string' },
                },
              },
            },
          },
        },
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/dump': {
      put: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'upload',
        summary: 'Upload a dump',
        parameters: [accountId, databaseId],
        requestBody: {
          required: true,
          content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
        },
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/rename': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'rename',
        summary: 'Rename D1 Database',
        parameters: [accountId, databaseId],
        requestBody: {
          content: {
            'application/json': {
              schema: { type: 'object', properties: { database_id: { type: 'string' }, name: { type: 'string' } } },
            },
          },
        },
        responses: ok,
      },
    },
    // Cloudflare's d1 query body: one query, or a batch (a `oneOf`).
    '/accounts/{account_id}/d1/database/{database_id}/raw': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'raw',
        summary: 'Raw D1 Database query',
        parameters: [accountId, databaseId],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  querySchema,
                  {
                    type: 'object',
                    required: ['batch'],
                    properties: { batch: { type: 'array', items: querySchema } },
                  },
                ],
              },
            },
          },
        },
        responses: ok,
      },
    },
    // Cloudflare's hyperdrive create body: an origin or an integration. Each member has both
    // properties, and the one it does not use is an empty object.
    '/accounts/{account_id}/hyperdrive/configs': {
      post: {
        'x-forge-group-name': 'hyperdrive',
        'x-forge-method-name': 'create',
        summary: 'Create Hyperdrive',
        parameters: [accountId],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['name', 'origin'],
                    properties: {
                      name: { type: 'string' },
                      origin: {
                        type: 'object',
                        required: ['host'],
                        properties: { host: { type: 'string' }, port: { type: 'integer' } },
                      },
                      integration: { type: 'object', nullable: true },
                    },
                  },
                  {
                    type: 'object',
                    required: ['name', 'integration'],
                    properties: {
                      name: { type: 'string' },
                      origin: { type: 'object', nullable: true },
                      integration: {
                        type: 'object',
                        required: ['provider', 'database_name'],
                        properties: {
                          provider: { type: 'string', enum: ['planetscale'] },
                          database_name: { type: 'string' },
                          branch: { type: 'string' },
                        },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
        responses: ok,
      },
    },
    // Cloudflare's stream copy body: properties next to an `anyOf` that requires one of two.
    '/accounts/{account_id}/stream/copy': {
      post: {
        'x-forge-group-name': 'stream',
        'x-forge-method-name': 'copy',
        summary: 'Upload videos from a URL',
        parameters: [accountId],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  input: { type: 'string', description: 'The video URL.' },
                  url: { type: 'string', description: 'The video URL (deprecated).' },
                  creator: { type: 'string' },
                },
                anyOf: [{ type: 'object', required: ['input'] }, { type: 'object', required: ['url'] }],
              },
            },
          },
        },
        responses: ok,
      },
    },
    // A body with nested objects: each object's properties are flags named after both (spec R17).
    '/accounts/{account_id}/pools': {
      post: {
        'x-forge-group-name': 'pools',
        'x-forge-method-name': 'create',
        summary: 'Create Pool',
        parameters: [accountId],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/NewPool' } } },
        },
        responses: ok,
      },
    },
    // A union body whose first member has a nested object: `--batch` conflicts with each of its flags.
    '/accounts/{account_id}/pools/preview': {
      post: {
        'x-forge-group-name': 'pools',
        'x-forge-method-name': 'preview',
        summary: 'Preview Pool',
        parameters: [accountId],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  {
                    type: 'object',
                    required: ['name'],
                    properties: {
                      name: { type: 'string' },
                      location: { type: 'object', properties: { lat: { type: 'number' }, long: { type: 'number' } } },
                    },
                  },
                  { type: 'object', required: ['batch'], properties: { batch: { type: 'string' } } },
                ],
              },
            },
          },
        },
        responses: ok,
      },
    },
    // Cloudflare's zone setting: `value` is a string for most settings, and an object for some.
    '/accounts/{account_id}/options/{option_id}': {
      patch: {
        'x-forge-group-name': 'options',
        'x-forge-method-name': 'edit',
        summary: 'Edit Option',
        parameters: [
          accountId,
          { name: 'option_id', in: 'path', required: true, schema: { type: 'string' } },
          // A parameter with no type: text that is not JSON is the string.
          { name: 'tag', in: 'query', schema: {} },
          // Cloudflare's organizations `parent.id`: an ID, or the string `null` for no parent.
          { name: 'parent_id', in: 'query', schema: { anyOf: [{ type: 'string' }, { type: 'string', enum: ['null'] }] } },
          // Two string enums: one option, with the values of both as choices.
          {
            name: 'scope',
            in: 'query',
            schema: { oneOf: [{ type: 'string', enum: ['zone'] }, { type: 'string', enum: ['account'] }] },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  value: {
                    oneOf: [
                      { type: 'string', enum: ['on', 'off'] },
                      { type: 'object', properties: { enabled: { type: 'boolean' }, pool_id: { type: 'string' } } },
                      {
                        type: 'object',
                        required: ['cf', 'enabled', 'hostnames'],
                        properties: {
                          cf: { type: 'boolean' },
                          enabled: { type: 'boolean' },
                          hostnames: { type: 'array', items: { type: 'string' } },
                        },
                      },
                    ],
                  },
                  // An anyOf, flattened as a oneOf is. cf does not flatten it.
                  origin: {
                    anyOf: [
                      { type: 'object', properties: { host: { type: 'string' } } },
                      { type: 'object', properties: { port: { type: 'integer' } } },
                    ],
                  },
                  // A union with no string member and no object member: one option that takes JSON only.
                  ttl: { oneOf: [{ type: 'integer' }, { type: 'array', items: { type: 'integer' } }] },
                  // A union with a string member and no object member: text that is not JSON is the string.
                  mode: { oneOf: [{ type: 'string', enum: ['auto'] }, { type: 'integer' }] },
                  // A property with no type: no option, as in cf.
                  labels: { description: 'Any value.' },
                },
              },
            },
          },
        },
        responses: ok,
      },
    },
    '/xml': {
      post: {
        summary: 'Only XML',
        requestBody: { content: { 'application/xml': { schema: { type: 'string' } } } },
        responses: ok,
      },
    },
  },
}, 'bodyPaths').paths

/**
 * The `components` the body operations need. Untyped on purpose: the
 * OpenAPIV3 types do not allow `x-` keys on a schema, so the whole document
 * goes through {@link toDocumentObject} instead.
 */
const bodyComponents = {
  ...forgeDocument.components,
  schemas: {
    NewDatabase: {
      type: 'object',
      // `uuid` is required and readOnly: the API sets it, so a request leaves it out.
      required: ['name', 'uuid'],
      properties: {
        name: { type: 'string', description: 'The name.' },
        primary_location_hint: { type: 'string', enum: ['weur', 'enam'] },
        token: { type: 'string', description: 'A secret.', 'x-forge-sensitive': true },
        uuid: { type: 'string', readOnly: true },
        force: { type: 'boolean', description: 'Replace a database of the same name.' },
      },
    },
    PoolName: { type: 'string', minLength: 2 },
    // Its own model: PoolName with maxLength. PoolName itself has no maxLength.
    PoolCode: { allOf: [{ $ref: '#/components/schemas/PoolName' }], maxLength: 8 },
    NewPool: {
      type: 'object',
      required: ['name', 'location'],
      properties: {
        name: { type: 'string' },
        // Required, and `lat` is required in it: `--location-lat` is required in the body.
        location: {
          type: 'object',
          required: ['lat'],
          properties: { lat: { type: 'number', description: 'Latitude.' }, long: { type: 'number' } },
        },
        // Optional: `address` is required in it only when it is given.
        origin: {
          type: 'object',
          'x-forge-property-name': 'source',
          required: ['address'],
          properties: {
            address: { type: 'string' },
            key: { type: 'string', 'x-forge-sensitive': true },
            // Fern's name, inside a flattened object, where the enrichment defaults do not reach.
            weight: { type: 'number', 'x-fern-property-name': 'load_weight' },
            id: { type: 'string', readOnly: true },
            'v1.weight': { type: 'number' },
          },
        },
        // A component that is a one-member allOf with a keyword next to the reference.
        code: { $ref: '#/components/schemas/PoolCode' },
        alias: { $ref: '#/components/schemas/PoolName' },
        // Both names: Forge's wins over Fern's.
        label: { type: 'string', 'x-forge-property-name': 'tag', 'x-fern-property-name': 'caption' },
        // A map takes JSON, as does an object with no properties.
        headers: { type: 'object', additionalProperties: { type: 'string' } },
        // Four objects deep: the fourth takes JSON.
        settings: {
          type: 'object',
          properties: {
            a: {
              type: 'object',
              properties: {
                b: {
                  type: 'object',
                  properties: { c: { type: 'object', properties: { d: { type: 'string' } } }, e: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
  },
}

const databases = '/accounts/{account_id}/d1/database'

/**
 * The Forge-annotated document, with the body operations added. The body
 * `query` replaces Forge's `query`, which has no body.
 */
export const bodyDocument: OpenAPIV3.Document = toDocumentObject({
  ...forgeDocument,
  paths: {
    ...forgeDocument.paths,
    ...bodyPaths,
    // The trap: `d1 create` shares its path with Forge's `d1 list`. Merge the methods.
    [databases]: { ...forgeDocument.paths[databases], ...bodyPaths[databases] },
  },
  components: bodyComponents,
}, 'bodyDocument')
