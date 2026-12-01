import { assertEquals, assertThrows } from '@std/assert'
import { snakeCase } from '@/src/snakeCase.ts'
import { sanitizeIdentifier } from '@/src/sanitizeIdentifier.ts'
import { toStringLiteral } from '@/src/toStringLiteral.ts'
import { toModuleName } from '@/src/toModuleName.ts'
import { PyNameScope } from '@/src/PyNameScope.ts'
import { toInlineClassName } from '@/src/toInlineClassName.ts'
import { StackTrail } from '@skmtc/core'

Deno.test('snakeCase keeps an acronym as one word', () => {
  assertEquals(snakeCase('petId'), 'pet_id')
  assertEquals(snakeCase('HTTPResponse'), 'http_response')
  assertEquals(snakeCase('userID'), 'user_id')
  assertEquals(snakeCase('getApiPetsPetId'), 'get_api_pets_pet_id')
  assertEquals(snakeCase('first-name'), 'first_name')
  assertEquals(snakeCase('already_snake'), 'already_snake')
  // The trap: `IDs` is not `I` and `Ds`.
  assertEquals(snakeCase('userIDs'), 'user_ids')
  assertEquals(snakeCase('imageURLs'), 'image_urls')
  assertEquals(snakeCase('APIs'), 'apis')
  // A leading underscore keeps `_id` apart from `id`.
  assertEquals(snakeCase('_id'), '_id')
})

Deno.test('sanitizeIdentifier repairs a keyword, a leading digit and a bad character', () => {
  assertEquals(sanitizeIdentifier('pet_id'), 'pet_id')
  assertEquals(sanitizeIdentifier('class'), 'class_')
  assertEquals(sanitizeIdentifier('2fa'), '_2fa')
  assertEquals(sanitizeIdentifier('first-name'), 'first_name')
  assertEquals(sanitizeIdentifier(''), '_')
  // A soft keyword is a legal identifier and stays.
  assertEquals(sanitizeIdentifier('type'), 'type')
})

Deno.test('toStringLiteral escapes a quote and a backslash', () => {
  assertEquals(toStringLiteral('fine-tune'), '"fine-tune"')
  assertEquals(toStringLiteral('say "hi"\\'), '"say \\"hi\\"\\\\"')
})

Deno.test('toModuleName writes an export path as a relative import', () => {
  const destinationPath = '@/petstore/resources/pets.py'

  assertEquals(toModuleName({ destinationPath, module: 'pydantic' }), 'pydantic')
  assertEquals(toModuleName({ destinationPath, module: '@/petstore/resources/owners.py' }), '.owners')
  assertEquals(toModuleName({ destinationPath, module: '@/petstore/types/pet.py' }), '..types.pet')
  assertEquals(toModuleName({ destinationPath, module: '@/petstore/_client.py' }), '.._client')
  assertEquals(toModuleName({ destinationPath, module: '@/petstore/types/__init__.py' }), '..types')
  assertEquals(toModuleName({ destinationPath, module: '@/petstore/resources/__init__.py' }), '.')
})

Deno.test('toModuleName refuses a file name that Python reads as a package', () => {
  // The trap: the default generated suffix gives `pet.generated.py`, and
  // `from .pet.generated import Pet` looks for a package named `pet`.
  assertThrows(
    () => toModuleName({ destinationPath: '@/a/b.py', module: '@/a/pet.generated.py' }),
    Error,
    'settings.generatedSuffix'
  )
})

Deno.test('toModuleName names the repair for a part that is a keyword', () => {
  // The suffix is not the cause here, so the message must not name it.
  const error = assertThrows(
    () => toModuleName({ destinationPath: '@/a/b.py', module: '@/a/class.py' }),
    Error,
    'sanitizeIdentifier(snakeCase(name))'
  )

  assertEquals(error.message.includes('generatedSuffix'), false)
})

Deno.test('PyNameScope gives each name once', () => {
  const names = new PyNameScope(['self'])

  assertEquals(names.claim('user_id'), 'user_id')
  assertEquals(names.claim('user_id'), 'user_id_2')
  assertEquals(names.claim('user_id'), 'user_id_3')
  // A reserved name is taken from the start.
  assertEquals(names.claim('self'), 'self_2')
  // The trap: a name that equals a number that was given out.
  assertEquals(names.claim('user_id_2'), 'user_id_2_2')
})

Deno.test('toInlineClassName names an inline schema from its place', () => {
  const toName = (frames: string[]) => toInlineClassName(new StackTrail(frames))

  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'shipTo']), 'OrderShipTo')
  assertEquals(
    toName(['paths', '/pets', 'post', 'requestBody', 'content', 'application/json', 'schema']),
    'PetsPostBody'
  )
  assertEquals(
    toName(['paths', '/store/inventory', 'get', 'responses', '200', 'content', 'application/json', 'schema']),
    'StoreInventoryGetResponse200'
  )
  assertEquals(toName(['components', 'schemas', 'Order', 'properties', 'lines', 'items']), 'OrderLinesItem')
})

Deno.test('toInlineClassName keeps a property that is named as a keyword', () => {
  // The trap: `content` and `schema` are keywords of the document too. Read
  // by its text, such a property adds nothing, and the class takes the name
  // of its parent.
  const toName = (frames: string[]) => toInlineClassName(new StackTrail(frames))

  assertEquals(toName(['components', 'schemas', 'Message', 'properties', 'content']), 'MessageContent')
  assertEquals(toName(['components', 'schemas', 'Form', 'properties', 'schema']), 'FormSchema')
  assertEquals(toName(['components', 'schemas', 'Form', 'properties', 'properties']), 'FormProperties')
  // A component named as a keyword.
  assertEquals(toName(['components', 'schemas', 'content', 'properties', 'text']), 'ContentText')
})
