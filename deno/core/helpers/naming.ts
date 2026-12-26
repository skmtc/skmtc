import { camelCase, capitalize } from '@/helpers/strings.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { Method } from '@/types/Method.ts'

/**
 * Determines the endpoint type based on HTTP method.
 *
 * @param operation - The OpenAPI operation to analyze
 * @returns 'query' for GET and QUERY operations, 'mutation' for all others
 *
 * @example
 * ```typescript
 * const getOp = new OasOperation({ summary: nothing, description: nothing, security: nothing, servers: nothing, method: 'get', path: '/users' });
 * console.log(toEndpointType(getOp)); // 'query'
 *
 * const postOp = new OasOperation({ summary: nothing, description: nothing, security: nothing, servers: nothing, method: 'post', path: '/users' });
 * console.log(toEndpointType(postOp)); // 'mutation'
 * ```
 */
export const toEndpointType = (operation: OasOperation): 'query' | 'mutation' => {
  // QUERY is safe and idempotent, like GET.
  return operation.method === 'get' || operation.method === 'query' ? 'query' : 'mutation'
}

/**
 * Generates endpoint name in the `camelCase{method}Api{path}` format.
 *
 * @param operation - The OpenAPI operation
 * @returns Camel-cased endpoint name
 *
 * @example
 * ```typescript
 * const op = new OasOperation({ summary: nothing, description: nothing, security: nothing, servers: nothing, method: 'post', path: '/users/{id}/profile' });
 * console.log(toEndpointName(op)); // 'CreateApiUsersIdProfile'
 * ```
 */
export const toEndpointName = (operation: OasOperation): string => {
  const { path, method } = operation

  return toEndpointNameOf({ method, path })
}

/** The text between the verb and the path in an endpoint name, when a run sets no other. */
export const DEFAULT_ENDPOINT_INFIX = 'Api'

type ToEndpointNameOfArgs = {
  method: Method
  /** The path as the document has it: `/users/{id}`. */
  path: string
  /** The text between the verb and the path. `''` gives `CreateUsers`. */
  infix?: string
}

/**
 * The endpoint name of a method and a path: `CreateApiUsersId` for `post` and
 * `/users/{id}`. {@link toEndpointName} is this for a parsed operation. Code
 * that reads a document before it is parsed, such as `extractInlineSchemas`,
 * calls this, so both give one name.
 */
export const toEndpointNameOf = ({
  method,
  path,
  infix = DEFAULT_ENDPOINT_INFIX
}: ToEndpointNameOfArgs): string => camelCase(`${toMethodVerb(method)}${infix}${path}`)

/**
 * Generates response type name for an operation.
 *
 * @param operation - The OpenAPI operation
 * @returns Response type name with 'Response' suffix
 *
 * @example
 * ```typescript
 * const op = new OasOperation({ summary: nothing, description: nothing, security: nothing, servers: nothing, method: 'get', path: '/users' });
 * console.log(toResponseName(op)); // 'getApiUsersResponse'
 * ```
 */
export const toResponseName = (operation: OasOperation): string => {
  const operationName = toEndpointName(operation)

  return `${operationName}Response`
}

/**
 * Generates arguments type name for an operation.
 *
 * @param operation - The OpenAPI operation
 * @returns Arguments type name with 'Args' suffix
 *
 * @example
 * ```typescript
 * const op = new OasOperation({ summary: nothing, description: nothing, security: nothing, servers: nothing, method: 'put', path: '/users/{id}' });
 * console.log(toArgsName(op)); // 'updateApiUsersIdArgs'
 * ```
 */
export const toArgsName = (operation: OasOperation): string => {
  const operationName = toEndpointName(operation)

  return `${operationName}Args`
}

/**
 * Converts HTTP method to a descriptive verb.
 *
 * @param method - HTTP method
 * @returns Descriptive verb for the method
 *
 * @example
 * ```typescript
 * console.log(toMethodVerb('post')); // 'Create'
 * console.log(toMethodVerb('put'));  // 'Update'
 * console.log(toMethodVerb('get'));  // 'get'
 * console.log(toMethodVerb('delete')); // 'delete'
 * console.log(toMethodVerb('query')); // 'Query'
 * ```
 */
export const toMethodVerb = (method: Method): string => {
  switch (method) {
    case 'post':
      return 'Create'
    case 'put':
      return 'Update'
    default:
      return capitalize(method)
  }
}
