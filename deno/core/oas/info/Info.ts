import type { Maybe } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
import type { OasContact } from '../contact/Contact.ts'
import type { OasLicense } from '../license/License.ts'

/**
 * Constructor fields for {@link OasInfo}.
 */
export type InfoFields = {
  /** The title of the API */
  title: string
  /** The version of the OpenAPI document */
  version: string
  /** A description of the API */
  description: Maybe<string>
  /** A URL to the Terms of Service for the API */
  termsOfService: Maybe<string>
  /** The contact information for the exposed API */
  contact: Maybe<OasContact>
  /** The license information for the exposed API */
  license: Maybe<OasLicense>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents an Info Object in the OpenAPI Specification.
 *
 * The `OasInfo` class encapsulates metadata about the API including its title,
 * version, description, and contact information. This information is displayed
 * in API documentation and helps developers understand what the API does and
 * how to use it effectively.
 *
 * This class provides essential API metadata that appears at the top level
 * of OpenAPI documents and drives documentation generation and tooling.
 *
 * ## Key Features
 *
 * - **API Identification**: Title and version information for API tracking
 * - **Documentation**: Rich description support for API overview
 * - **Contact Information**: Developer contact details and support resources
 * - **Legal Information**: License and terms of service references
 * - **Extension Support**: Custom fields for additional metadata
 *
 * @example Basic API information
 * ```typescript
 * import { OasInfo, Present, nothing } from '@skmtc/core';
 *
 * const apiInfo = new OasInfo({
 *   termsOfService: nothing,
 *   contact: nothing,
 *   license: nothing,
 *   title: 'Pet Store API',
 *   version: '1.0.0',
 *   description: new Present('A sample API that uses a petstore as an example')
 * });
 * ```
 *
 * @example Complete API metadata
 * ```typescript
 * import { OasContact, OasInfo, OasLicense, Present } from '@skmtc/core';
 *
 * const fullApiInfo = new OasInfo({
 *   title: 'E-Commerce Platform API',
 *   version: '2.1.0',
 *   description: new Present('Comprehensive e-commerce API for managing products, orders, and customers'),
 *   termsOfService: new Present('https://api.example.com/terms'),
 *   contact: new Present(new OasContact({
 *     name: new Present('API Support Team'),
 *     url: new Present('https://api.example.com/support'),
 *     email: new Present('api-support@example.com')
 *   })),
 *   license: new Present(new OasLicense({
 *     name: new Present('MIT'),
 *     url: new Present('https://opensource.org/licenses/MIT')
 *   }))
 * });
 * ```
 *
 * @example Versioned API with semantic versioning
 * ```typescript
 * import { OasContact, OasInfo, Present, nothing } from '@skmtc/core';
 *
 * const versionedInfo = new OasInfo({
 *   termsOfService: nothing,
 *   license: nothing,
 *   title: 'User Management Service',
 *   version: '3.2.1',
 *   description: new Present('RESTful API for user authentication and profile management'),
 *   contact: new Present(new OasContact({
 *     url: nothing,
 *     name: new Present('Development Team'),
 *     email: new Present('dev@company.com')
 *   }))
 * });
 * ```
 */
export class OasInfo {
  /** Type identifier for this OAS info object */
  oasType: 'info' = 'info'
  /** Private storage for all info fields */
  #fields: InfoFields

  /**
   * Creates a new OasInfo instance.
   *
   * @param fields - API information fields including title, version, description, and contact details
   */
  constructor(fields: InfoFields) {
    this.#fields = fields
  }

  /**
   * Gets the API title.
   *
   * @returns The title of the API
   */
  get title(): string {
    return this.#fields.title
  }

  /**
   * Gets the API description.
   *
   * @returns Optional detailed description of the API's purpose and functionality
   */
  get description(): Maybe<string> {
    return this.#fields.description
  }

  /**
   * Gets the terms of service URL.
   *
   * @returns URL pointing to the API's terms of service, or `nothing`
   */
  get termsOfService(): Maybe<string> {
    return this.#fields.termsOfService
  }

  /**
   * Gets the contact information.
   *
   * @returns Contact information for API support and inquiries, or `nothing`
   */
  get contact(): Maybe<OasContact> {
    return this.#fields.contact
  }

  /**
   * Gets the license information.
   *
   * @returns License information governing API usage, or `nothing`
   */
  get license(): Maybe<OasLicense> {
    return this.#fields.license
  }

  /**
   * Gets the API version.
   *
   * @returns The version string of the API (e.g., '1.0.0', '2.1.3')
   */
  get version(): string {
    return this.#fields.version
  }

  /** Specification Extension fields, empty when there are none */
  get extensionFields(): Readonly<Record<string, unknown>> {
    return this.#fields.extensionFields ?? emptyRecord
  }
}
