/**
 * The `snake_case` form of a name: Python's convention for modules,
 * functions, parameters and attributes (PEP 8).
 *
 * - A run of capitals is one word, so an acronym stays together, also
 *   with a plural `s` (`userIDs`).
 * - A leading underscore stays, so `_id` and `id` give two names.
 *
 * Two names of a document can still give one name (`user-id` and
 * `user_id`). The generator that writes a list of names makes them
 * unique.
 *
 * @example
 * ```typescript
 * snakeCase('petId')            // 'pet_id'
 * snakeCase('HTTPResponse')     // 'http_response'
 * snakeCase('userIDs')          // 'user_ids'
 * snakeCase('getApiPetsPetId')  // 'get_api_pets_pet_id'
 * snakeCase('first-name')       // 'first_name'
 * snakeCase('_id')              // '_id'
 * ```
 */
export const snakeCase = (value: string): string => {
  const words = value
    // `IDs` is the acronym `ID` with a plural `s`, not `I` and `Ds`.
    .replace(/([A-Z])([A-Z]+)s(?![a-z])/g, (_, first: string, rest: string) =>
      `${first}${rest.toLowerCase()}s`
    )
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()

  return value.startsWith('_') ? `_${words}` : words
}
