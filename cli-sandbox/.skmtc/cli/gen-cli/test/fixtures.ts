import type { OpenAPIV3 } from 'openapi-types'

/** A `database_id` path parameter, shared by the item operations. */
const databaseId: OpenAPIV3.ParameterObject = {
  name: 'database_id',
  in: 'path',
  required: true,
  description: 'The database to act on.',
  schema: { type: 'string' },
}

const ok: OpenAPIV3.ResponsesObject = { '200': { description: 'OK' } }

/**
 * Four operations: three commands in group `databases`, and one in its
 * subgroup `databases tables`.
 */
export const treeDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Fixture API', version: '1.2.3', description: 'A fixture for the command tree.' },
  paths: {
    '/databases': {
      get: { summary: 'List databases', responses: ok },
      post: { summary: 'Create a database', responses: ok },
    },
    '/databases/{database_id}': {
      get: { summary: 'Get a database', parameters: [databaseId], responses: ok },
    },
    '/databases/{database_id}/tables': {
      get: { summary: 'List tables', parameters: [databaseId], responses: ok },
    },
  },
}

/**
 * The tree document, plus `POST /databases/{database_id}/tables`. By the
 * action rule that is a command `tables` in group `databases`, and
 * `databases` already has a subgroup `tables` (spec R6).
 */
export const clashDocument: OpenAPIV3.Document = {
  ...treeDocument,
  paths: {
    ...treeDocument.paths,
    '/databases/{database_id}/tables': {
      get: { summary: 'List tables', parameters: [databaseId], responses: ok },
      post: { summary: 'Run the tables action', parameters: [databaseId], responses: ok },
    },
  },
}
