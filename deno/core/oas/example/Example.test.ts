import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assertEquals } from '@std/assert'
import { OasExample } from './Example.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasExample', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ name: 'John Doe', age: 30 }),
        summary: new Present('Example user'),
        description: new Present('A typical user object with name and age'),
        externalValue: new Present('https://example.com/user.json'),
        extensionFields: { 'x-custom': 'metadata' }
      })

      assertEquals(example.oasType, 'example')
      assertEquals(example.value, new Present({ name: 'John Doe', age: 30 }))
      assertEquals(example.summary, new Present('Example user'))
      assertEquals(example.description, new Present('A typical user object with name and age'))
      assertEquals(example.externalValue, new Present('https://example.com/user.json'))
      assertEquals(example.extensionFields, { 'x-custom': 'metadata' })
    })

    await t.step('should initialize with minimal required properties (just value)', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present('simple string value') })

      assertEquals(example.oasType, 'example')
      assertEquals(example.value, new Present('simple string value'))
      assertEquals(example.summary, nothing)
      assertEquals(example.description, nothing)
      assertEquals(example.externalValue, nothing)
      assertEquals(example.extensionFields, {})
    })

    await t.step('should handle optional properties correctly', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present(42),
        summary: new Present('Number example')
      })

      assertEquals(example.value, new Present(42))
      assertEquals(example.summary, new Present('Number example'))
      assertEquals(example.description, nothing)
      assertEquals(example.externalValue, nothing)
    })

    await t.step('should set oasType to example', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present('test') })
      assertEquals(example.oasType, 'example')
    })

    await t.step('should handle extension fields (x-* properties)', () => {
      const extensionFields = {
        'x-category': 'authentication',
        'x-priority': 'high',
        'x-metadata': { nested: { deep: 'value' } }
      }

      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('test'),
        extensionFields
      })

      assertEquals(example.extensionFields, extensionFields)
      assertEquals(example.extensionFields?.['x-category'], 'authentication')
      assertEquals(example.extensionFields?.['x-priority'], 'high')
    })

    await t.step('should handle both value and externalValue', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ default: 'fallback' }),
        externalValue: new Present('https://api.example.com/examples/user.json'),
        summary: new Present('User example with external reference')
      })

      assertEquals(example.value, new Present({ default: 'fallback' }))
      assertEquals(example.externalValue, new Present('https://api.example.com/examples/user.json'))
      assertEquals(example.summary, new Present('User example with external reference'))
    })
  })

  await t.step('isRef() method', async t => {
    await t.step('should return false for OasExample instance (not a reference)', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('test value'),
        summary: new Present('Test example')
      })

      assertEquals(example.isRef(), false)
    })

    await t.step('should work correctly with type narrowing', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present(123) })

      if (!example.isRef()) {
        // Type should be OasExample here, not OasRef<'example'>
        assertEquals(example.oasType, 'example')
        assertEquals(example.value, new Present(123))
      }
    })

    await t.step('should always return false regardless of properties', () => {
      const examples = [
        new OasExample({ ...fillers.OasExample, value: new Present('string') }),
        new OasExample({ ...fillers.OasExample, value: new Present(42), summary: new Present('Number') }),
        new OasExample({ ...fillers.OasExample, value: new Present({ complex: 'object' }), description: new Present('Desc') }),
        new OasExample({ ...fillers.OasExample, value: new Present([1, 2, 3]), externalValue: new Present('https://example.com') })
      ]

      examples.forEach(example => {
        assertEquals(example.isRef(), false)
      })
    })
  })

  await t.step('resolve() method', async t => {
    await t.step('should return self when called on OasExample instance', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('Bearer token123'),
        summary: new Present('Auth token example'),
        description: new Present('Example of a valid bearer token')
      })

      const resolved = example.resolve()

      assertEquals(resolved, example)
      assertEquals(resolved.value, new Present('Bearer token123'))
      assertEquals(resolved.summary, new Present('Auth token example'))
    })

    await t.step('should not throw errors', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present(null) })
      const resolved = example.resolve()
      assertEquals(resolved, example)
    })

    await t.step('should maintain all properties after resolve', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ user: 'admin', role: 'administrator' }),
        summary: new Present('Admin user'),
        description: new Present('Example of an administrator user object'),
        externalValue: new Present('https://docs.example.com/admin.json'),
        extensionFields: { 'x-version': '2.0' }
      })

      const resolved = example.resolve()

      assertEquals(resolved.value, new Present({ user: 'admin', role: 'administrator' }))
      assertEquals(resolved.summary, new Present('Admin user'))
      assertEquals(resolved.description, new Present('Example of an administrator user object'))
      assertEquals(resolved.externalValue, new Present('https://docs.example.com/admin.json'))
      assertEquals(resolved.extensionFields, { 'x-version': '2.0' })
    })
  })

  await t.step('resolveOnce() method', async t => {
    await t.step('should return self when called on OasExample instance', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present([1, 2, 3, 4, 5]),
        summary: new Present('Array example')
      })

      const resolved = example.resolveOnce()

      assertEquals(resolved, example)
      assertEquals(resolved.value, new Present([1, 2, 3, 4, 5]))
    })

    await t.step('should behave identically to resolve() for non-reference examples', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present(true),
        summary: new Present('Boolean example'),
        description: new Present('Example of a boolean value')
      })

      const resolved = example.resolve()
      const resolvedOnce = example.resolveOnce()

      assertEquals(resolved, resolvedOnce)
      assertEquals(resolved, example)
    })

    await t.step('should maintain all properties after resolveOnce', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ status: 'active', count: 100 }),
        summary: new Present('Status response'),
        description: new Present('Example status response'),
        extensionFields: { 'x-tags': ['status', 'health'] }
      })

      const resolved = example.resolveOnce()

      assertEquals(resolved.value, new Present({ status: 'active', count: 100 }))
      assertEquals(resolved.summary, new Present('Status response'))
      assertEquals(resolved.description, new Present('Example status response'))
      assertEquals(resolved.extensionFields, { 'x-tags': ['status', 'health'] })
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step('should convert example to OpenAPI v3 JSON format', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('example value'),
        summary: new Present('Simple example'),
        description: new Present('A simple string example')
      })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.value, 'example value')
      assertEquals(result.summary, 'Simple example')
      assertEquals(result.description, 'A simple string example')
    })

    await t.step('should include all standard properties (summary, description, value)', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ id: 123, name: 'Product A' }),
        summary: new Present('Product example'),
        description: new Present('Example of a product object with ID and name')
      })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.summary, 'Product example')
      assertEquals(result.description, 'Example of a product object with ID and name')
      assertEquals(result.value, { id: 123, name: 'Product A' })
    })

    await t.step('should emit the 3.2 dataValue and serializedValue when set', () => {
      const example = new OasExample({ ...fillers.OasExample, dataValue: new Present({ id: 1 }), serializedValue: new Present('{"id":1}') })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.dataValue, { id: 1 })
      assertEquals(result.serializedValue, '{"id":1}')
    })

    await t.step('should leave out dataValue and serializedValue when unset', () => {
      const result = toJsonSchema(new OasExample({ ...fillers.OasExample, value: new Present(42) }), { resolve: false })

      assertEquals('dataValue' in result, false)
      assertEquals('serializedValue' in result, false)
    })

    await t.step('should handle examples with only value', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present(42) })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.value, 42)
      assertEquals(result.summary, undefined)
      assertEquals(result.description, undefined)
    })

    await t.step('should handle examples with all properties', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present(['item1', 'item2', 'item3']),
        summary: new Present('Array of items'),
        description: new Present('Example showing an array of string items'),
        externalValue: new Present('https://example.com/items.json'),
        extensionFields: { 'x-source': 'database' }
      })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.value, ['item1', 'item2', 'item3'])
      assertEquals(result.summary, 'Array of items')
      assertEquals(result.description, 'Example showing an array of string items')
      assertEquals(result.externalValue, 'https://example.com/items.json')
    })

    await t.step('should keep an externalValue-only example addressable', () => {
      // Without `externalValue` this round-trips to an Example Object holding
      // neither an inline value nor a pointer to one.
      const example = new OasExample({ ...fillers.OasExample, externalValue: new Present('https://example.com/big.json') })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.externalValue, 'https://example.com/big.json')
      assertEquals(result.value, undefined)
    })

    await t.step('should include externalValue alongside value', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('test'),
        externalValue: new Present('https://example.com/external.json')
      })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.externalValue, 'https://example.com/external.json')
      assertEquals(result.value, 'test')
    })

    await t.step('should handle undefined summary and description', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present({ key: 'value' })
      })

      const result = toJsonSchema(example, { resolve: false })

      assertEquals(result.summary, undefined)
      assertEquals(result.description, undefined)
      assertEquals(result.value, { key: 'value' })
    })
  })

  await t.step('property handling', async t => {
    await t.step('should handle value property with string type', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present('string value') })
      assertEquals(example.value, new Present('string value'))
      assertEquals(typeof example.value.valueOr(undefined), 'string')
    })

    await t.step('should handle value property with number type', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present(123.45) })
      assertEquals(example.value, new Present(123.45))
      assertEquals(typeof example.value.valueOr(undefined), 'number')
    })

    await t.step('should handle value property with object type', () => {
      const objectValue = {
        id: 1,
        name: 'Test',
        nested: { deep: { property: 'value' } }
      }
      const example = new OasExample({ ...fillers.OasExample, value: new Present(objectValue) })

      assertEquals(example.value, new Present(objectValue))
      assertEquals(typeof example.value, 'object')
    })

    await t.step('should handle value property with array type', () => {
      const arrayValue = [
        { id: 1, name: 'First' },
        { id: 2, name: 'Second' },
        { id: 3, name: 'Third' }
      ]
      const example = new OasExample({ ...fillers.OasExample, value: new Present(arrayValue) })

      assertEquals(example.value, new Present(arrayValue))
      assertEquals(Array.isArray(example.value.valueOr(undefined)), true)
    })

    await t.step('should handle value property with null', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present(null) })
      assertEquals(example.value, new Present(null))
    })

    await t.step('should handle value property with boolean type', () => {
      const trueExample = new OasExample({ ...fillers.OasExample, value: new Present(true) })
      const falseExample = new OasExample({ ...fillers.OasExample, value: new Present(false) })

      assertEquals(trueExample.value, new Present(true))
      assertEquals(falseExample.value, new Present(false))
    })

    await t.step('should handle externalValue for external reference URLs', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('placeholder'),
        externalValue: new Present('https://api.example.com/v1/examples/user-response.json')
      })

      assertEquals(example.externalValue, new Present('https://api.example.com/v1/examples/user-response.json'))
    })

    await t.step('should handle summary field', () => {
      const shortSummary = new OasExample({
        ...fillers.OasExample,
        value: new Present('test'),
        summary: new Present('Short')
      })
      const longSummary = new OasExample({
        ...fillers.OasExample,
        value: new Present('test'),
        summary: new Present('A much longer summary that describes the example in detail')
      })

      assertEquals(shortSummary.summary, new Present('Short'))
      assertEquals(
        longSummary.summary,
        new Present('A much longer summary that describes the example in detail')
      )
    })

    await t.step('should handle description field', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('test'),
        description:
          new Present('This is a detailed description that provides extensive information about what this example represents and how it should be used in the API documentation.')
      })

      assertEquals(
        example.description,
        new Present('This is a detailed description that provides extensive information about what this example represents and how it should be used in the API documentation.')
      )
    })
  })

  await t.step('edge cases and integration', async t => {
    await t.step('should handle example with only value', () => {
      const example = new OasExample({ ...fillers.OasExample, value: new Present('minimal') })

      assertEquals(example.value, new Present('minimal'))
      assertEquals(example.summary, nothing)
      assertEquals(example.description, nothing)
      assertEquals(example.externalValue, nothing)
      assertEquals(example.extensionFields, {})
    })

    await t.step('should handle example with only externalValue (and required value)', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: nothing, // Still required in constructor
        externalValue: new Present('https://example.com/external-example.json'),
        summary: new Present('External example')
      })

      assertEquals(example.value, nothing)
      assertEquals(example.externalValue, new Present('https://example.com/external-example.json'))
      assertEquals(example.summary, new Present('External example'))
    })

    await t.step('should handle example with extension fields only', () => {
      const example = new OasExample({
        ...fillers.OasExample,
        value: new Present('value'),
        extensionFields: {
          'x-custom-1': 'value1',
          'x-custom-2': { complex: 'object' }
        }
      })

      assertEquals(example.extensionFields?.['x-custom-1'], 'value1')
      assertEquals(example.extensionFields?.['x-custom-2'], { complex: 'object' })
      assertEquals(example.summary, nothing)
      assertEquals(example.description, nothing)
    })

    await t.step('should work with realistic API response examples', () => {
      // Success response example
      const successExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          status: 200,
          data: { id: 123, name: 'John Doe', email: 'john@example.com' },
          message: 'User retrieved successfully'
        }),
        summary: new Present('Successful user retrieval'),
        description: new Present('Example of a successful GET /users/:id response')
      })

      // Error response example
      const errorExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          status: 404,
          error: 'Not Found',
          message: 'User with ID 999 not found'
        }),
        summary: new Present('User not found error'),
        description: new Present('Example of a 404 error response when user does not exist')
      })

      // Pagination example
      const paginationExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          data: [{ id: 1 }, { id: 2 }, { id: 3 }],
          page: 1,
          per_page: 10,
          total: 100,
          total_pages: 10
        }),
        summary: new Present('Paginated results'),
        description: new Present('Example showing paginated list of users')
      })

      assertEquals(successExample.value !== null, true)
      assertEquals(errorExample.value !== null, true)
      assertEquals(paginationExample.value !== null, true)
    })

    await t.step('should work with request body examples', () => {
      // Create user request example
      const createUserExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          name: 'Jane Smith',
          email: 'jane.smith@example.com',
          password: 'SecureP@ssw0rd!',
          role: 'user'
        }),
        summary: new Present('Create user request'),
        description: new Present('Example payload for creating a new user')
      })

      // Update user request example
      const updateUserExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          name: 'Jane Smith-Jones',
          email: 'jane.jones@example.com'
        }),
        summary: new Present('Update user request'),
        description: new Present('Example payload for partially updating user information')
      })

      assertEquals(typeof createUserExample.value, 'object')
      assertEquals(typeof updateUserExample.value, 'object')
    })

    await t.step('should handle examples with complex nested structures', () => {
      const complexExample = new OasExample({
        ...fillers.OasExample,
        value: new Present({
          user: {
            profile: {
              personal: {
                firstName: 'John',
                lastName: 'Doe',
                dateOfBirth: '1990-01-01'
              },
              contact: {
                email: 'john@example.com',
                phone: '+1-555-0123',
                address: {
                  street: '123 Main St',
                  city: 'Springfield',
                  country: 'USA',
                  zipCode: '12345'
                }
              }
            },
            preferences: {
              notifications: { email: true, sms: false, push: true },
              privacy: { shareData: false, showProfile: true }
            }
          },
          metadata: {
            created: '2024-01-01T00:00:00Z',
            updated: '2024-01-15T10:30:00Z',
            version: 2
          }
        }),
        summary: new Present('Complex user object'),
        description: new Present('Example showing a deeply nested user profile structure')
      })

      assertEquals(typeof complexExample.value, 'object')
      assertEquals(complexExample.summary, new Present('Complex user object'))
    })
  })
})
