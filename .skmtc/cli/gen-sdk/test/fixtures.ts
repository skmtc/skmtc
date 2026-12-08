import type { OpenAPIV3 } from 'openapi-types'

const databaseId = { name: 'database_id', in: 'path', required: true, schema: { type: 'string' } } as const
const ok = { '200': { description: 'OK' } }

/**
 * One operation for each part a request can have: a response the document
 * names, one it does not, a query parameter that is not exploded, a header
 * whose name is not an identifier, a required body, an optional body, no
 * argument at all, several ways to authenticate, and a body the SDK cannot
 * send.
 */
export const sdkDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Fixture API', version: '1.2.3' },
  servers: [{ url: 'https://{host}/v1', variables: { host: { default: 'api.example.com' } } }],
  security: [{ bearerAuth: [] }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
      keyA: { type: 'apiKey', in: 'header', name: 'X-Key-A' },
      keyB: { type: 'apiKey', in: 'query', name: 'key_b' },
      digest: { type: 'http', scheme: 'digest' },
    },
    schemas: {
      Database: {
        type: 'object',
        required: ['uuid', 'name'],
        properties: { uuid: { type: 'string' }, name: { type: 'string' } },
      },
      NewDatabase: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' }, token: { type: 'string' } },
      },
    },
  },
  paths: {
    '/databases/{database_id}': {
      get: {
        parameters: [databaseId],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Database' } } },
          },
        },
      },
    },
    '/databases': {
      get: {
        parameters: [
          { name: 'tag', in: 'query', explode: false, schema: { type: 'array', items: { type: 'string' } } },
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'X-Trace-Id', in: 'header', schema: { type: 'string' } },
        ],
        security: [{ keyA: [], keyB: [] }, { digest: [] }, {}],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['result'],
                  properties: { result: { type: 'array', items: { $ref: '#/components/schemas/Database' } } },
                },
              },
            },
          },
        },
      },
      post: {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/NewDatabase' } } },
        },
        responses: ok,
      },
    },
    // Names that clash: a query parameter called `body` beside a body, the name `database_id` in the path and in
    // the query, and the three header names that OpenAPI says to ignore.
    '/databases/{database_id}/rows': {
      post: {
        parameters: [
          databaseId,
          { name: 'database_id', in: 'query', schema: { type: 'string' } },
          { name: 'body', in: 'query', schema: { type: 'string' } },
          { name: 'Authorization', in: 'header', schema: { type: 'string' } },
          { name: 'content-type', in: 'header', schema: { type: 'string' } },
          { name: 'Accept', in: 'header', schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/NewDatabase' } } },
        },
        responses: ok,
      },
    },
    '/databases/{database_id}/labels': {
      put: {
        parameters: [databaseId],
        requestBody: {
          content: {
            'application/json': { schema: { type: 'object', properties: { color: { type: 'string' } } } },
          },
        },
        responses: ok,
      },
    },
    '/health': {
      // Its one parameter is a header that OpenAPI says to ignore, so the operation takes nothing.
      get: {
        parameters: [{ name: 'Authorization', in: 'header', schema: { type: 'string' } }],
        security: [],
        responses: ok,
      },
    },
    '/databases/{database_id}/import': {
      post: {
        parameters: [databaseId],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: { file: { type: 'string', format: 'binary' }, label: { type: 'string' } },
              },
            },
          },
        },
        responses: ok,
      },
    },
    // A raw body with no schema, and a raw body of text.
    '/databases/{database_id}/dump': {
      put: {
        parameters: [databaseId],
        requestBody: { required: true, content: { 'application/octet-stream': {} } },
        responses: ok,
      },
    },
    '/databases/{database_id}/note': {
      put: {
        parameters: [databaseId],
        requestBody: { content: { 'text/plain': { schema: { type: 'string' } } } },
        responses: ok,
      },
    },
    // A JSON body whose media type is not `application/json`.
    '/databases/{database_id}/name': {
      patch: {
        parameters: [databaseId],
        requestBody: {
          required: true,
          content: {
            'application/merge-patch+json': { schema: { type: 'object', properties: { name: { type: 'string' } } } },
          },
        },
        responses: ok,
      },
    },
    '/tokens': {
      post: {
        requestBody: {
          required: true,
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                required: ['grant_type'],
                properties: { grant_type: { type: 'string' }, scope: { type: 'array', items: { type: 'string' } } },
              },
            },
          },
        },
        responses: ok,
      },
    },
    // Two media types: the JSON one is sent, also when it is not the first.
    '/tokens/refresh': {
      post: {
        requestBody: {
          required: true,
          content: {
            'application/x-www-form-urlencoded': {
              schema: { type: 'object', properties: { form_token: { type: 'string' } } },
            },
            'application/json': { schema: { type: 'object', properties: { json_token: { type: 'string' } } } },
          },
        },
        responses: ok,
      },
    },
    // A JSON body that the document gives no schema: there is no type for it, so `args` has no body.
    '/databases/{database_id}/ping': {
      post: {
        parameters: [databaseId],
        requestBody: { content: { 'application/json': {} } },
        responses: ok,
      },
    },
    // A body that the SDK cannot encode: the operation gets no function.
    '/databases/{database_id}/feed': {
      post: {
        parameters: [databaseId],
        requestBody: { required: true, content: { 'application/xml': { schema: { type: 'string' } } } },
        responses: ok,
      },
    },
  },
}
