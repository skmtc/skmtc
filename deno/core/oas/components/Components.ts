import type { OasResponse } from '../response/Response.ts'
import type { OasParameter } from '../parameter/Parameter.ts'
import type { OasExample } from '../example/Example.ts'
import type { OasRequestBody } from '../requestBody/RequestBody.ts'
import type { OasHeader } from '../header/Header.ts'
import type { OasLink } from '../link/Link.ts'
import type { OasRef } from '../ref/Ref.ts'
import type { OasSchema } from '../schema/Schema.ts'
import type { RefName } from '../../types/RefName.ts'
import type { OasSecurityScheme } from '../securitySchemes/SecurityScheme.ts'

/**
 * Available component types in an OpenAPI document.
 */
export const componentsKeys = [
  'schemas',
  'responses',
  'parameters',
  'examples',
  'requestBodies',
  'headers',
  'securitySchemes',
  'links'
]

/**
 * Constructor fields for {@link OasComponents}.
 */
export type ComponentsFields = {
  /** Reusable schema components */
  schemas?: Record<RefName, OasSchema | OasRef<'schema'>>
  /** Reusable response components */
  responses?: Record<RefName, OasResponse | OasRef<'response'>>
  /** Reusable parameter components */
  parameters?: Record<RefName, OasParameter | OasRef<'parameter'>>
  /** Reusable example components */
  examples?: Record<RefName, OasExample | OasRef<'example'>>
  /** Reusable request body components */
  requestBodies?: Record<RefName, OasRequestBody | OasRef<'requestBody'>>
  /** Reusable header components */
  headers?: Record<RefName, OasHeader | OasRef<'header'>>
  /** Reusable security scheme components */
  securitySchemes?: Record<string, OasSecurityScheme | OasRef<'securityScheme'>>
  /** Reusable link components */
  links?: Record<RefName, OasLink | OasRef<'link'>>
  /** Custom extension fields (x-* properties) */
  extensionFields?: Record<string, unknown>
}

/** One entry of any {@link ComponentsFields} bucket. */
export type ComponentsEntry =
  | OasSchema
  | OasRef<'schema'>
  | OasResponse
  | OasRef<'response'>
  | OasParameter
  | OasRef<'parameter'>
  | OasExample
  | OasRef<'example'>
  | OasRequestBody
  | OasRef<'requestBody'>
  | OasHeader
  | OasRef<'header'>
  | OasSecurityScheme
  | OasRef<'securityScheme'>
  | OasLink
  | OasRef<'link'>

/** Copy of `record` without `name`, and the value it held. */
const withoutEntry = <K extends string, T>(
  record: Record<K, T>,
  name: K
): { removed: T | undefined; rest: Record<K, T> } => {
  if (!Object.hasOwn(record, name)) {
    return { removed: undefined, rest: record }
  }

  const rest = { ...record }
  const removed = rest[name]
  delete rest[name]

  return { removed, rest }
}

/**
 * Represents the OpenAPI Components Object in the SKMTC OAS processing system.
 *
 * The `OasComponents` class manages the reusable components section of an OpenAPI
 * document, providing centralized access to shared schemas, responses, parameters,
 * and other reusable elements that can be referenced throughout the API specification.
 *
 * This class serves as the central registry for all reusable components, enabling
 * efficient reference resolution and reducing duplication in OpenAPI documents.
 *
 * ## Key Features
 *
 * - **Schema Management**: Central repository for reusable data schemas
 * - **Response Reuse**: Common response definitions for consistent API responses
 * - **Parameter Standardization**: Shared parameter definitions across operations
 * - **Reference Resolution**: Support for internal references ($ref) to components
 * - **Type Safety**: Strongly typed access to different component categories
 * - **Extension Support**: Custom OpenAPI extension field handling
 *
 * @example Basic component access
 * ```typescript
 * import type { OasDocument } from '@skmtc/core';
 *
 * // Created during document parsing
 * declare const document: OasDocument
 * const { components } = document;
 *
 * // Access schemas and responses by name
 * const [firstName] = components.toSchemasRefNames();
 * const firstSchema = firstName === undefined ? undefined : components.schemas[firstName];
 * const responseNames = Object.keys(components.responses);
 * ```
 *
 * @example Schema management
 * ```typescript
 * import type { OasComponents } from '@skmtc/core';
 *
 * declare const components: OasComponents
 *
 * // Get all schema reference names
 * const schemaNames = components.toSchemasRefNames();
 * console.log(schemaNames); // ['User', 'Product', 'ObsoleteSchema']
 *
 * // Remove a schema (useful for processing)
 * const obsoleteName = schemaNames.find(name => name === 'ObsoleteSchema');
 * if (obsoleteName !== undefined) {
 *   const removedSchema = components.removeSchema(obsoleteName);
 *   console.log('Removed:', removedSchema);
 * }
 *
 * // Check remaining schemas
 * console.log('Remaining:', components.toSchemasRefNames());
 * ```
 *
 * @example Parameter reuse
 * ```typescript
 * import { OasComponents, OasInteger, OasParameter, Present, nothing } from '@skmtc/core';
 *
 * const toPageParameter = (name: string, maximum: number | undefined, defaultValue: number) =>
 *   new OasParameter({
 *     style: nothing,
 *     name,
 *     location: 'query',
 *     description: nothing,
 *     schema: new Present(new OasInteger({
 *       title: nothing,
 *       description: nothing,
 *       format: nothing,
 *       default: new Present(defaultValue),
 *       enums: nothing,
 *       example: nothing,
 *       multipleOf: nothing,
 *       maximum: maximum === undefined ? nothing : new Present(maximum),
 *       minimum: new Present(1)
 *     }))
 *   })
 *
 * const components = new OasComponents({
 *   parameters: Object.fromEntries([
 *     ['PageSize', toPageParameter('pageSize', 100, 20)],
 *     ['PageNumber', toPageParameter('page', undefined, 1)]
 *   ])
 * });
 *
 * // These parameters can be referenced in operations:
 * // $ref: '#/components/parameters/PageSize'
 * // $ref: '#/components/parameters/PageNumber'
 * ```
 *
 * @example Response standardization
 * ```typescript
 * import { OasComponents, OasMediaType, OasResponse, Present, nothing } from '@skmtc/core';
 * import type { OasRef } from '@skmtc/core';
 *
 * // `$ref`s to the object schemas `SuccessBody` and `ValidationErrorBody`
 * declare const successRef: OasRef<'schema'>
 * declare const validationErrorRef: OasRef<'schema'>
 *
 * const toJsonResponse = (description: string, schema: OasRef<'schema'>) =>
 *   new OasResponse({
 *     summary: nothing,
 *     description: new Present(description),
 *     content: {
 *       'application/json': new OasMediaType({ itemSchema: nothing, itemEncoding: nothing, mediaType: 'application/json', schema: new Present(schema) })
 *     }
 *   })
 *
 * const components = new OasComponents({
 *   responses: Object.fromEntries([
 *     ['Success', toJsonResponse('Successful operation', successRef)],
 *     ['ValidationError', toJsonResponse('Validation failed', validationErrorRef)]
 *   ])
 * });
 *
 * // Standardized responses across all operations
 * ```
 *
 * @example Processing components in generators
 * ```typescript
 * import type { OasDocument } from '@skmtc/core';
 *
 * class ComponentProcessor {
 *   processDocument(document: OasDocument) {
 *     const components = document.components;
 *     if (!components) return;
 *
 *     // Process all schemas
 *     if (components.schemas) {
 *       Object.entries(components.schemas).forEach(([name, schema]) => {
 *         if (schema.isRef()) {
 *           console.log(`Schema ${name} is a reference to ${schema.$ref}`);
 *         } else {
 *           console.log(`Schema ${name} is a direct definition`);
 *         }
 *       });
 *     }
 *
 *     // Process parameters
 *     if (components.parameters) {
 *       Object.keys(components.parameters).forEach(paramName => {
 *         console.log(`Reusable parameter: ${paramName}`);
 *       });
 *     }
 *   }
 * }
 * ```
 */
export class OasComponents {
  /** Static identifier property for OasComponents */
  oasType = 'components' as const
  /** @internal */
  #fields: Required<ComponentsFields>
  /** The schemas that `removeEntry` took out, and that `#fields.schemas` still has: see {@link #toSchemas}. */
  #removedSchemas: Set<RefName> = new Set()

  /**
   * Creates a new OasComponents instance.
   *
   * @param fields - Component definitions (defaults to empty object)
   *
   * @example
   * ```typescript
   * import type { OasResponse, OasSchema } from '@skmtc/core';
   *
   * declare const userSchema: OasSchema
   * declare const productSchema: OasSchema
   * declare const notFoundResponse: OasResponse
   *
   * const components = new OasComponents({
   *   schemas: Object.fromEntries([
   *     ['User', userSchema],
   *     ['Product', productSchema]
   *   ]),
   *   responses: Object.fromEntries([['NotFound', notFoundResponse]])
   * });
   * ```
   */
  constructor(fields: ComponentsFields = {}) {
    // A component type the document leaves out is an empty record.
    this.#fields = {
      schemas: fields.schemas ?? {},
      responses: fields.responses ?? {},
      parameters: fields.parameters ?? {},
      examples: fields.examples ?? {},
      requestBodies: fields.requestBodies ?? {},
      headers: fields.headers ?? {},
      securitySchemes: fields.securitySchemes ?? {},
      links: fields.links ?? {},
      extensionFields: fields.extensionFields ?? {}
    }
  }

  /**
   * Gets all schema reference names.
   *
   * This method extracts the keys from the schemas object and returns them
   * as an array of RefName types. Useful for iterating over all available
   * schemas or checking schema availability.
   *
   * @returns Array of reference names for all schemas
   *
   * @example
   * ```typescript
   * import type { OasSchema } from '@skmtc/core';
   *
   * declare const userSchema: OasSchema
   * declare const productSchema: OasSchema
   * declare const orderSchema: OasSchema
   *
   * const components = new OasComponents({
   *   schemas: Object.fromEntries([
   *     ['User', userSchema],
   *     ['Product', productSchema],
   *     ['Order', orderSchema]
   *   ])
   * });
   *
   * const schemaNames = components.toSchemasRefNames();
   * console.log(schemaNames); // ['User', 'Product', 'Order']
   *
   * // Use for processing
   * schemaNames.forEach(name => {
   *   const schema = components.schemas?.[name];
   *   console.log(`Processing schema: ${name}`);
   * });
   * ```
   */
  toSchemasRefNames(): RefName[] {
    return Object.keys(this.#toSchemas()) as RefName[]
  }

  /** Record holding re-usable {@link OasSchema} objects or Refs  */
  get schemas(): Record<RefName, OasSchema | OasRef<'schema'>> {
    return this.#toSchemas()
  }

  /** Adds `schemas`, after the schemas the components have. */
  addSchemas(schemas: Record<string, OasSchema | OasRef<'schema'>>): void {
    this.#fields.schemas = { ...this.#toSchemas(), ...schemas }
  }

  /**
   * The schemas, without those that `removeEntry` took out. One copy of the
   * record leaves out each schema removed since the last read. A copy for
   * each removal costs the size of the record every time, and the parser
   * removes some hundred schemas from a record of some thousand.
   */
  #toSchemas(): Record<RefName, OasSchema | OasRef<'schema'>> {
    if (this.#removedSchemas.size > 0) {
      const rest = { ...this.#fields.schemas }

      this.#removedSchemas.forEach(refName => {
        delete rest[refName]
      })

      this.#fields.schemas = rest
      this.#removedSchemas = new Set()
    }

    return this.#fields.schemas
  }

  /**
   * Removes a schema from the components and returns it.
   *
   * This method permanently removes a schema from the components object
   * and returns the removed schema. This is useful during processing when
   * you need to extract and handle specific schemas separately.
   *
   * @param refName - The reference name of the schema to remove
   * @returns The removed schema object or reference
   *
   * @throws {Error} When the schema doesn't exist or schemas object is undefined
   *
   * @example
   * ```typescript
   * import type { OasSchema } from '@skmtc/core';
   *
   * declare const userSchema: OasSchema
   * declare const productSchema: OasSchema
   * declare const internalSchema: OasSchema
   *
   * const components = new OasComponents({
   *   schemas: Object.fromEntries([
   *     ['User', userSchema],
   *     ['Product', productSchema],
   *     ['Internal', internalSchema]
   *   ])
   * });
   *
   * // Remove internal schema that shouldn't be exposed
   * const internalName = components.toSchemasRefNames().find(name => name === 'Internal');
   * if (internalName !== undefined) {
   *   const removed = components.removeSchema(internalName);
   *
   *   // Process removed schema separately
   *   if (!removed.isRef()) {
   *     console.log('Processing internal schema privately');
   *   }
   * }
   *
   * // Check remaining schemas
   * console.log(components.toSchemasRefNames()); // ['User', 'Product']
   * ```
   */
  removeSchema(refName: RefName): OasSchema | OasRef<'schema'> {
    const { [refName]: removed, ...rest } = this.#toSchemas()

    this.#fields.schemas = rest

    return removed
  }

  /**
   * Removes the entry `refName` from the `bucket` record (`schemas`,
   * `requestBodies`, `headers`, …) and returns it.
   *
   * Returns `undefined` when the bucket has no such entry, and for a bucket
   * outside {@link componentsKeys}.
   */
  removeEntry(bucket: string, refName: RefName): ComponentsEntry | undefined {
    const fields = this.#fields

    switch (bucket) {
      case 'schemas': {
        if (!Object.hasOwn(fields.schemas, refName) || this.#removedSchemas.has(refName)) {
          return undefined
        }

        // The next read of the schemas leaves it out (`#toSchemas`).
        this.#removedSchemas.add(refName)

        return fields.schemas[refName]
      }
      case 'responses': {
        const { removed, rest } = withoutEntry(fields.responses, refName)
        fields.responses = rest
        return removed
      }
      case 'parameters': {
        const { removed, rest } = withoutEntry(fields.parameters, refName)
        fields.parameters = rest
        return removed
      }
      case 'examples': {
        const { removed, rest } = withoutEntry(fields.examples, refName)
        fields.examples = rest
        return removed
      }
      case 'requestBodies': {
        const { removed, rest } = withoutEntry(fields.requestBodies, refName)
        fields.requestBodies = rest
        return removed
      }
      case 'headers': {
        const { removed, rest } = withoutEntry(fields.headers, refName)
        fields.headers = rest
        return removed
      }
      case 'securitySchemes': {
        const { removed, rest } = withoutEntry(fields.securitySchemes, refName)
        fields.securitySchemes = rest
        return removed
      }
      case 'links': {
        const { removed, rest } = withoutEntry(fields.links, refName)
        fields.links = rest
        return removed
      }
      default:
        return undefined
    }
  }

  /** Record holding re-usable {@link OasResponse} objects or Refs  */
  get responses(): Record<RefName, OasResponse | OasRef<'response'>> {
    return this.#fields.responses
  }

  /** Record holding re-usable {@link OasParameter} objects or Refs  */
  get parameters(): Record<RefName, OasParameter | OasRef<'parameter'>> {
    return this.#fields.parameters
  }

  /** Record holding re-usable {@link OasExample} objects or Refs  */
  get examples(): Record<RefName, OasExample | OasRef<'example'>> {
    return this.#fields.examples
  }

  /** Record holding re-usable {@link OasRequestBody} objects or Refs  */
  get requestBodies(): Record<RefName, OasRequestBody | OasRef<'requestBody'>> {
    return this.#fields.requestBodies
  }

  /** Record holding re-usable {@link OasHeader} objects or Refs  */
  get headers(): Record<RefName, OasHeader | OasRef<'header'>> {
    return this.#fields.headers
  }

  /** Record holding re-usable {@link OasSecurityScheme} objects or Refs  */
  get securitySchemes(): Record<string, OasSecurityScheme | OasRef<'securityScheme'>> {
    return this.#fields.securitySchemes
  }

  /** Record holding re-usable {@link OasLink} objects or Refs  */
  get links(): Record<RefName, OasLink | OasRef<'link'>> {
    return this.#fields.links
  }

  /** Specification Extension fields */
  get extensionFields(): Record<string, unknown> {
    return this.#fields.extensionFields
  }
}
