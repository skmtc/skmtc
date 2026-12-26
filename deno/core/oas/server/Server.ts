import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'
import type { OasServerVariable } from '../serverVariable/ServerVariable.ts'

/**
 * Constructor fields for {@link OasServer}.
 *
 * Defines the configuration options available when creating server instances,
 * including URL, description, variables, and extension fields.
 */
export type ServerFields = {
  description: Maybe<string>
  /** Name that identifies the server (OpenAPI 3.2) */
  name?: string | undefined
  url: string
  variables?: Readonly<Record<string, OasServerVariable>> | undefined
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Server Object in the OpenAPI Specification.
 *
 * The `OasServer` class encapsulates server connectivity information, including
 * the server URL, optional description, and variable definitions for URL templating.
 * Servers are used to specify different environments (development, staging, production)
 * or different API versions that clients can connect to.
 *
 * @example Basic server
 * ```typescript
 * const server = new OasServer({
 *   ...OasServer.filler,
 *   url: 'https://api.example.com/v1',
 *   description: new Present('Production API server')
 * });
 * ```
 *
 * @example Server with variables
 * ```typescript
 * const server = new OasServer({
 *   ...OasServer.filler,
 *   url: 'https://{environment}.example.com/{version}',
 *   description: new Present('Configurable API server'),
 *   variables: {
 *     environment: new OasServerVariable({
 *       ...OasServerVariable.filler,
 *       enum: ['api', 'staging', 'dev'],
 *       default: 'api',
 *       description: new Present('API environment')
 *     }),
 *     version: new OasServerVariable({
 *       ...OasServerVariable.filler,
 *       default: 'v1',
 *       description: new Present('API version')
 *     })
 *   }
 * });
 * ```
 */
export class OasServer {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description', Nothing>> = Object.freeze({
    description: nothing
  })

  /** Type identifier for this OAS server */
  oasType: 'server' = 'server'
  /** Human-readable description of the server */
  description: Maybe<string>
  /** Name that identifies the server (OpenAPI 3.2) */
  name: string | undefined
  /** Server URL with optional variable templating */
  url: string
  /** Variable definitions for URL templating */
  variables: Readonly<Record<string, OasServerVariable>>
  /** Custom extension fields (x-* properties) */
  extensionFields: Readonly<Record<string, unknown>>
  /**
   * Creates a new OasServer instance.
   *
   * @param fields - Server configuration including URL, description, and variables
   */
  constructor(fields: ServerFields) {
    this.description = fields.description
    this.name = fields.name
    this.url = fields.url
    this.variables = fields.variables ?? emptyRecord
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  /**
   * Determines if this server is a reference object.
   *
   * @returns Always false since servers are not reference objects in OpenAPI
   */
  isRef(): boolean {
    return false
  }

  /**
   * Resolves this server object.
   *
   * @returns The server instance itself since it's already a concrete object
   */
  resolve(): OasServer {
    return this
  }

  /**
   * Resolves this server object one level.
   *
   * @returns The server instance itself since it's already a concrete object
   */
  resolveOnce(): OasServer {
    return this
  }
}
