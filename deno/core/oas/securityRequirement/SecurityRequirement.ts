import type { OpenAPIV3 } from 'openapi-types'
import type { OasDocument } from '../document/Document.ts'
import type { OasSecurityScheme } from '../securitySchemes/SecurityScheme.ts'
export type SecurityFields = {
  requirement: Record<string, string[]>
}

/**
 * The security schemes that a request needs together. When an operation has
 * more than one requirement, a request needs to satisfy only one of them.
 *
 * A requirement with no schemes lets a request have no security.
 */
export class OasSecurityRequirement {
  oasType: 'securityRequirement' = 'securityRequirement'
  /** The name of each scheme, with the scopes that the request needs. */
  requirement: Record<string, string[]>
  #oasDocument: OasDocument
  constructor(fields: SecurityFields, oasDocument: OasDocument) {
    this.requirement = fields.requirement
    this.#oasDocument = oasDocument
  }

  /**
   * The schemes that `requirement` names, without their names and scopes. It
   * leaves out `mutualTLS` schemes, which core does not parse, so it can give
   * fewer schemes than a request needs.
   *
   * @throws {DanglingRefError} when a scheme is a reference that names nothing
   * and `parse.danglingRefs` keeps it
   */
  toSecurityScheme(): OasSecurityScheme[] {
    return Object.keys(this.requirement)
      .map(key => this.#oasDocument.components?.securitySchemes?.[key]?.resolve())
      .filter(securityScheme => securityScheme !== undefined)
  }

  toJsonSchema(): OpenAPIV3.SecurityRequirementObject {
    return {
      ...this.requirement
    }
  }
}
