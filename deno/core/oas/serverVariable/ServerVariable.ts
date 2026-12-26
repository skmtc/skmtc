import { nothing, type Nothing } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { Maybe } from '@/dsl/Nothing.ts'

/**
 * Fields for configuring an OpenAPI server variable object.
 *
 * Represents the configuration data needed to create a server variable,
 * including default values, enumeration constraints, and extensions.
 */
export type ServerVariableFields = {
  /** Human-readable description of the server variable */
  description: Maybe<string>
  /** Default value for the server variable */
  default: string
  /** Array of allowed values for the server variable */
  enums: Maybe<string[]>
  /** OpenAPI specification extensions */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents an OpenAPI server variable object.
 *
 * Server variables provide parameterization for server URLs,
 * allowing dynamic server configuration with default values
 * and enumeration constraints.
 *
 * @example Basic server variable
 * ```typescript
 * const serverVar = new OasServerVariable({
 *   ...OasServerVariable.filler,
 *   default: 'api',
 *   description: new Present('API version subdomain'),
 *   enums: new Present(['api', 'api-staging', 'api-dev'])
 * });
 *
 * console.log(serverVar.default); // 'api'
 * console.log(serverVar.enums);   // ['api', 'api-staging', 'api-dev']
 * ```
 */
export class OasServerVariable {
  /**
   * Every `Maybe` input as `nothing`. For a test, or for an instance that a generator makes itself:
   * spread it first, then give the inputs that you set. The parsers give each input by name.
   */
  static readonly filler: Readonly<Record<'description' | 'enums', Nothing>> = Object.freeze({
    description: nothing,
    enums: nothing
  })

  /** Type identifier for OAS server variable objects */
  oasType: 'serverVariable' = 'serverVariable'
  /** Human-readable description of the server variable */
  description: Maybe<string>
  /** Default value for the server variable */
  default: string
  /** Array of allowed values for the server variable */
  enums: Maybe<string[]>
  /** OpenAPI specification extensions */
  extensionFields: Readonly<Record<string, unknown>>
  constructor(fields: ServerVariableFields) {
    this.description = fields.description
    this.default = fields.default
    this.enums = fields.enums
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }

  isRef(): boolean {
    return false
  }

  resolve(): OasServerVariable {
    return this
  }

  resolveOnce(): OasServerVariable {
    return this
  }
}
