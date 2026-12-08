import { toDocumentObject } from './support.ts'
import type { OpenAPIV3 } from 'openapi-types'

const accountId = { name: 'account_id', in: 'path', required: true, schema: { type: 'string' } }
const databaseId = {
  name: 'database_id',
  in: 'path',
  required: true,
  description: 'D1 database identifier (UUID).',
  schema: { type: 'string' },
}
const ok = { '200': { description: 'OK' } }

/**
 * D1-like operations named by `x-forge-*` extensions, as in the Cloudflare
 * spec. The paths alone would name them `accounts d1 database ...`.
 */
export const forgeDocument: OpenAPIV3.Document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Fixture API', version: '1.2.3' },
  servers: [{ url: 'https://{host}/client/v4', variables: { host: { default: 'api.example.com' } } }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  security: [{ bearerAuth: [] }],
  'x-forge-commands': {
    d1: { description: 'D1 databases.', groups: { 'time-travel': { description: 'Point-in-time backups.' } } },
  },
  'x-forge-group-info': {
    d1: { time_travel: { description: 'Restore a database from a bookmark.', 'x-forge-epilogue': 'See the D1 docs.' } },
  },
  paths: {
    '/accounts/{account_id}/d1/database': {
      get: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'list',
        'x-forge-availability': 'beta',
        summary: 'List D1 Databases',
        parameters: [
          accountId,
          { name: 'name', in: 'query', description: 'A database name to search for.', schema: { type: 'string' } },
          {
            name: 'page',
            in: 'query',
            description: 'Page number.',
            schema: { type: 'integer', default: 1, minimum: 1 },
          },
          {
            name: 'order',
            in: 'query',
            description: 'Sort order.',
            schema: { type: 'string', enum: ['asc', 'desc'] },
          },
          { name: 'Authorization', in: 'header', schema: { type: 'string' } },
        ],
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}': {
      get: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'get',
        'x-forge-hidden': true,
        summary: 'Get D1 Database',
        parameters: [accountId, databaseId],
        responses: ok,
      },
      delete: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'delete',
        'x-forge-require-confirmation': 'This deletes the database.',
        summary: 'Delete D1 Database',
        parameters: [accountId, databaseId],
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/query': {
      post: {
        'x-forge-group-name': 'd1',
        'x-forge-method-name': 'query',
        summary: 'Query D1 Database',
        parameters: [databaseId, accountId],
        responses: ok,
      },
    },
    '/accounts/{account_id}/d1/database/{database_id}/time_travel/restore': {
      post: {
        'x-forge-group-name': ['d1', 'time_travel'],
        'x-forge-method-name': 'restore',
        summary: 'Restore D1 Database to a bookmark',
        'x-forge-params': { bookmark: { required: true } },
        parameters: [
          accountId,
          databaseId,
          { name: 'bookmark', in: 'query', description: 'A bookmark to restore to.', schema: { type: 'string' } },
          { name: 'force', in: 'query', description: 'Restore over newer data.', schema: { type: 'boolean' } },
          { name: 'cf-version', in: 'header', description: 'API version.', schema: { type: 'string' } },
        ],
        responses: ok,
      },
    },
    '/broken': {
      get: { 'x-forge-hidden': 'yes', summary: 'A wrong-typed extension', responses: ok },
    },
  },
}, 'forgeDocument')
