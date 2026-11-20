export type DiscriminatorFields = {
  propertyName: string
  mapping?: Record<string, string>
  /** Schema to use when the discriminating value has no mapping entry (OpenAPI 3.2) */
  defaultMapping?: string
}

/**
 * The discriminator of an {@link OasUnion}. The value of its `propertyName`
 * property shows which member of the union a value is.
 *
 * `mapping` and `defaultMapping` name schemas as the document does: with a
 * pointer (`#/components/schemas/Cat`) or only a name (`Cat`).
 */
export class OasDiscriminator {
  oasType: 'discriminator' = 'discriminator'
  propertyName: string
  mapping: Record<string, string>
  defaultMapping?: string

  constructor(fields: DiscriminatorFields) {
    this.propertyName = fields.propertyName
    this.mapping = fields.mapping ?? {}
    this.defaultMapping = fields.defaultMapping
  }
}
