/**
 * The `snake_case` form of a name: Python's convention for modules,
 * functions, parameters and attributes (PEP 8).
 *
 * A run of capitals is one word, so an acronym stays together.
 *
 * @example
 * ```typescript
 * snakeCase('petId')            // 'pet_id'
 * snakeCase('HTTPResponse')     // 'http_response'
 * snakeCase('getApiPetsPetId')  // 'get_api_pets_pet_id'
 * snakeCase('first-name')       // 'first_name'
 * ```
 */
export const snakeCase = (value: string): string =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
