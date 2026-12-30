import type { Maybe } from '@/dsl/Nothing.ts'
import { emptyRecord } from '@/helpers/empty.ts'
/**
 * Constructor fields for {@link OasContact}.
 *
 * Defines the configuration options for creating contact information,
 * including name, URL, email, and extension fields.
 */
export type ContactFields = {
  name: Maybe<string>
  url: Maybe<string>
  email: Maybe<string>
  extensionFields?: Readonly<Record<string, unknown>>
}

/**
 * Represents a Contact Object in the OpenAPI Specification.
 *
 * The `OasContact` class encapsulates contact information for the API,
 * providing details about who to contact for support, questions, or issues.
 * This information is typically displayed in API documentation.
 *
 * @example Basic contact information
 * ```typescript
 * import { OasContact, Present, nothing } from '@skmtc/core';
 *
 * const contact = new OasContact({
 *   url: nothing,
 *   name: new Present('API Support Team'),
 *   email: new Present('support@example.com')
 * });
 * ```
 *
 * @example Complete contact details
 * ```typescript
 * const fullContact = new OasContact({
 *   name: new Present('John Doe'),
 *   url: new Present('https://example.com/contact'),
 *   email: new Present('john@example.com')
 * });
 * ```
 */
export class OasContact {
  /** Type identifier for this OAS contact object */
  oasType = 'contact' as const

  /** The identifying name of the contact person/organization */
  name: Maybe<string>
  /** URL pointing to the contact information */
  url: Maybe<string>
  /** Email address of the contact person/organization */
  email: Maybe<string>
  /** Custom extension fields (x-* properties) for additional contact metadata */
  extensionFields: Readonly<Record<string, unknown>>

  /**
   * Creates a new OasContact instance.
   *
   * @param fields - Contact information fields including name, URL, and email
   */
  constructor(fields: ContactFields) {
    this.name = fields.name
    this.url = fields.url
    this.email = fields.email
    this.extensionFields = fields.extensionFields ?? emptyRecord
  }
}
