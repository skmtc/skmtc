import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertExists } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { OasArray } from './Array.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasArray', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const items = new OasUnknown(fillers.OasUnknown)
      const array = new OasArray({
        items,
        title: new Present('User Array'),
        description: new Present('An array of user objects'),
        nullable: true,
        uniqueItems: true,
        extensionFields: { 'x-custom': 'metadata' },
        example: new Present([{ id: 1 }, { id: 2 }]),
        maxItems: new Present(100),
        minItems: new Present(1),
        enums: new Present([[{ id: 1 }], [{ id: 2 }]]),
        defaultValue: new Present([{ id: 0 }]),
        readOnly: true,
        writeOnly: false,
        deprecated: false
      })

      assertEquals(array.oasType, 'schema')
      assertEquals(array.type, 'array')
      assertEquals(array.items, items)
      assertEquals(array.title, new Present('User Array'))
      assertEquals(array.description, new Present('An array of user objects'))
      assertEquals(array.nullable, true)
      assertEquals(array.uniqueItems, true)
      assertEquals(array.extensionFields, { 'x-custom': 'metadata' })
      assertEquals(array.example, new Present([{ id: 1 }, { id: 2 }]))
      assertEquals(array.maxItems, new Present(100))
      assertEquals(array.minItems, new Present(1))
      assertEquals(array.enums, new Present([[{ id: 1 }], [{ id: 2 }]]))
      assertEquals(array.defaultValue, new Present([{ id: 0 }]))
      assertEquals(array.readOnly, true)
      assertEquals(array.writeOnly, false)
      assertEquals(array.deprecated, false)
    })

    await t.step('should initialize with minimal required properties (just items)', () => {
      const items = new OasUnknown(fillers.OasUnknown)
      const array = new OasArray({ ...fillers.OasArray, items })

      assertEquals(array.oasType, 'schema')
      assertEquals(array.type, 'array')
      assertEquals(array.items, items)
      assertEquals(array.title, nothing)
      assertEquals(array.description, nothing)
      assertEquals(array.nullable, undefined)
      assertEquals(array.uniqueItems, false)
      assertEquals(array.extensionFields, {})
      assertEquals(array.example, nothing)
      assertEquals(array.maxItems, nothing)
      assertEquals(array.minItems, nothing)
      assertEquals(array.enums, nothing)
      assertEquals(array.defaultValue, nothing)
      assertEquals(array.readOnly, undefined)
      assertEquals(array.writeOnly, undefined)
      assertEquals(array.deprecated, undefined)
    })

    await t.step('should handle optional properties correctly', () => {
      const items = new OasUnknown(fillers.OasUnknown)
      const array = new OasArray({
        ...fillers.OasArray,
        items,
        title: new Present('String Array'),
        maxItems: new Present(10)
      })

      assertEquals(array.items, items)
      assertEquals(array.title, new Present('String Array'))
      assertEquals(array.maxItems, new Present(10))
      assertEquals(array.description, nothing)
      assertEquals(array.nullable, undefined)
    })

    await t.step('should set oasType to schema and type to array', () => {
      const items = new OasUnknown(fillers.OasUnknown)
      const array = new OasArray({ ...fillers.OasArray, items })

      assertEquals(array.oasType, 'schema')
      assertEquals(array.type, 'array')
    })

    await t.step('should handle extension fields (x-* properties)', () => {
      const extensionFields = {
        'x-category': 'collection',
        'x-priority': 'high',
        'x-metadata': { nested: { deep: 'value' } }
      }

      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        extensionFields
      })

      assertEquals(array.extensionFields, extensionFields)
      assertEquals(array.extensionFields?.['x-category'], 'collection')
      assertEquals(array.extensionFields?.['x-priority'], 'high')
    })

    await t.step('should handle nullable arrays with null example', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        nullable: true,
        example: new Present(null)
      })

      assertEquals(array.nullable, true)
      assertEquals(array.example, new Present(null))
    })

    await t.step('should handle uniqueItems constraint', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        uniqueItems: true
      })

      assertEquals(array.uniqueItems, true)
    })
  })

  await t.step('isRef() method', async t => {
    await t.step('should return false for OasArray instance (not a reference)', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Test Array')
      })

      assertEquals(array.isRef(), false)
    })

    await t.step('should work correctly with type narrowing', () => {
      const array = new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown) })

      if (!array.isRef()) {
        // Type should be OasArray here, not OasRef<'schema'>
        assertEquals(array.oasType, 'schema')
        assertEquals(array.type, 'array')
      }
    })

    await t.step('should always return false regardless of properties', () => {
      const arrays = [
        new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown) }),
        new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown), title: new Present('Array') }),
        new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown), nullable: true }),
        new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown), maxItems: new Present(10), minItems: new Present(1) })
      ]

      arrays.forEach(array => {
        assertEquals(array.isRef(), false)
      })
    })
  })

  await t.step('resolve() method', async t => {
    await t.step('should return self when called on OasArray instance', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Items Array'),
        description: new Present('Array of items')
      })

      const resolved = array.resolve()

      assertEquals(resolved, array)
      assertEquals(resolved.title, new Present('Items Array'))
      assertEquals(resolved.description, new Present('Array of items'))
    })

    await t.step('should not throw errors', () => {
      const array = new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown) })
      const resolved = array.resolve()
      assertEquals(resolved, array)
    })

    await t.step('should maintain all properties after resolve', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Product Array'),
        description: new Present('Array of products'),
        nullable: true,
        uniqueItems: true,
        maxItems: new Present(50),
        minItems: new Present(5),
        extensionFields: { 'x-version': '2.0' }
      })

      const resolved = array.resolve()

      assertEquals(resolved.title, new Present('Product Array'))
      assertEquals(resolved.description, new Present('Array of products'))
      assertEquals(resolved.nullable, true)
      assertEquals(resolved.uniqueItems, true)
      assertEquals(resolved.maxItems, new Present(50))
      assertEquals(resolved.minItems, new Present(5))
      assertEquals(resolved.extensionFields, { 'x-version': '2.0' })
    })
  })

  await t.step('resolveOnce() method', async t => {
    await t.step('should return self when called on OasArray instance', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        example: new Present([1, 2, 3])
      })

      const resolved = array.resolveOnce()

      assertEquals(resolved, array)
      assertEquals(resolved.example, new Present([1, 2, 3]))
    })

    await t.step('should behave identically to resolve() for non-reference arrays', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Test Array'),
        description: new Present('Test description')
      })

      const resolved = array.resolve()
      const resolvedOnce = array.resolveOnce()

      assertEquals(resolved, resolvedOnce)
      assertEquals(resolved, array)
    })

    await t.step('should maintain all properties after resolveOnce', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Tags'),
        description: new Present('Array of tags'),
        example: new Present(['tag1', 'tag2', 'tag3']),
        uniqueItems: true,
        extensionFields: { 'x-tags': ['meta', 'collection'] }
      })

      const resolved = array.resolveOnce()

      assertEquals(resolved.title, new Present('Tags'))
      assertEquals(resolved.description, new Present('Array of tags'))
      assertEquals(resolved.example, new Present(['tag1', 'tag2', 'tag3']))
      assertEquals(resolved.uniqueItems, true)
      assertEquals(resolved.extensionFields, { 'x-tags': ['meta', 'collection'] })
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step('should convert array to OpenAPI v3 JSON format', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Simple Array'),
        description: new Present('A simple array')
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.type, 'array')
      assertEquals(result.title, 'Simple Array')
      assertEquals(result.description, 'A simple array')
      assertExists(result.items)
    })

    await t.step('should include all standard properties when provided', () => {
      const array = new OasArray({
        items: new OasUnknown({ ...fillers.OasUnknown, title: new Present('Item') }),
        title: new Present('Complete Array'),
        description: new Present('Array with all properties'),
        nullable: true,
        uniqueItems: true,
        maxItems: new Present(100),
        minItems: new Present(1),
        example: new Present([{ id: 1 }]),
        enums: new Present([[{ a: 1 }], [{ b: 2 }]]),
        defaultValue: new Present([{ default: true }]),
        readOnly: true,
        writeOnly: false
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.type, 'array')
      assertEquals(result.title, 'Complete Array')
      assertEquals(result.description, 'Array with all properties')
      assertEquals(result.nullable, true)
      assertEquals(result.uniqueItems, true)
      assertEquals(result.maxItems, 100)
      assertEquals(result.minItems, 1)
      assertEquals(result.example, [{ id: 1 }])
      assertEquals(result.enum, [[{ a: 1 }], [{ b: 2 }]])
      assertEquals(result.default, [{ default: true }])
      assertEquals(result.readOnly, true)
      assertEquals(result.writeOnly, false)
    })

    await t.step('should recursively convert items schema', () => {
      const itemsSchema = new OasUnknown({ ...fillers.OasUnknown, title: new Present('User'), description: new Present('User object') })
      const array = new OasArray({
        ...fillers.OasArray,
        items: itemsSchema,
        title: new Present('Users')
      })

      const result = toJsonSchema(array, { resolve: false })

      assertExists(result.items)
      // Items is a SchemaObject, not a ReferenceObject
      const items = result.items as OpenAPIV3.SchemaObject
      assertEquals(items.title, 'User')
      assertEquals(items.description, 'User object')
    })

    await t.step('should handle arrays with only items', () => {
      const array = new OasArray({ ...fillers.OasArray, items: new OasUnknown(fillers.OasUnknown) })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.type, 'array')
      assertExists(result.items)
      assertEquals(result.title, undefined)
      assertEquals(result.description, undefined)
    })

    await t.step('should handle nullable arrays', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        nullable: true
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.nullable, true)
    })

    await t.step('should handle example values', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        example: new Present(['value1', 'value2', 'value3'])
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.example, ['value1', 'value2', 'value3'])
    })

    await t.step('should handle enum arrays', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        enums: new Present([
          ['a', 'b'],
          ['c', 'd'],
          ['e', 'f']
        ])
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.enum, [
        ['a', 'b'],
        ['c', 'd'],
        ['e', 'f']
      ])
    })

    await t.step('should handle default values', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        defaultValue: new Present(['default1', 'default2'])
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.default, ['default1', 'default2'])
    })

    await t.step('should handle minItems and maxItems constraints', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        minItems: new Present(1),
        maxItems: new Present(10)
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.minItems, 1)
      assertEquals(result.maxItems, 10)
    })

    await t.step('should handle readOnly, writeOnly, and deprecated flags', () => {
      const readOnlyArray = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        readOnly: true
      })

      const writeOnlyArray = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        writeOnly: true
      })

      const result1 = toJsonSchema(readOnlyArray, { resolve: false })
      const result2 = toJsonSchema(writeOnlyArray, { resolve: false })

      assertEquals(result1.readOnly, true)
      assertEquals(result2.writeOnly, true)
    })

    await t.step('should handle uniqueItems constraint', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        uniqueItems: true
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.uniqueItems, true)
    })

    await t.step('should handle undefined optional fields', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown)
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.title, undefined)
      assertEquals(result.description, undefined)
      assertEquals(result.nullable, undefined)
      assertEquals(result.uniqueItems, undefined)
      assertEquals(result.maxItems, undefined)
      assertEquals(result.minItems, undefined)
    })
  })

  await t.step('property handling and edge cases', async t => {
    await t.step('should handle items with OasUnknown schema', () => {
      const items = new OasUnknown({ ...fillers.OasUnknown, title: new Present('Unknown Type') })
      const array = new OasArray({ ...fillers.OasArray, items })

      assertEquals(array.items, items)
      assertEquals(array.items.type, 'unknown')
    })

    await t.step('should handle empty example array', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        example: new Present([])
      })

      assertEquals(array.example, new Present([]))
    })

    await t.step('should handle empty enums array', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        enums: new Present([])
      })

      assertEquals(array.enums, new Present([]))
    })

    await t.step('should handle empty defaultValue array', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        defaultValue: new Present([])
      })

      assertEquals(array.defaultValue, new Present([]))
    })

    await t.step('should handle zero minItems', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        minItems: new Present(0)
      })

      assertEquals(array.minItems, new Present(0))
    })

    await t.step('should handle maxItems equal to minItems', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        minItems: new Present(5),
        maxItems: new Present(5)
      })

      assertEquals(array.minItems, new Present(5))
      assertEquals(array.maxItems, new Present(5))
    })

    await t.step('should handle nullable with null in enums', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        nullable: true,
        enums: new Present([['a'], null, ['b']])
      })

      assertEquals(array.nullable, true)
      assertEquals(array.enums, new Present([['a'], null, ['b']]))
    })

    await t.step('should handle nullable with null default value', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        nullable: true,
        defaultValue: new Present(null)
      })

      assertEquals(array.nullable, true)
      assertEquals(array.defaultValue, new Present(null))
    })

    await t.step('should handle deprecated flag', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        deprecated: true
      })

      assertEquals(array.deprecated, true)
    })

    await t.step('should handle complex nested extension fields', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        extensionFields: {
          'x-custom': {
            nested: {
              deeply: {
                value: 'test',
                array: [1, 2, 3]
              }
            }
          }
        }
      })

      assertExists(array.extensionFields)
      assertEquals(array.extensionFields['x-custom'], {
        nested: {
          deeply: {
            value: 'test',
            array: [1, 2, 3]
          }
        }
      })
    })
  })

  await t.step('realistic API scenarios', async t => {
    await t.step('should handle array of strings with constraints', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Tags'),
        description: new Present('Array of tag strings'),
        minItems: new Present(1),
        maxItems: new Present(10),
        uniqueItems: true,
        example: new Present(['typescript', 'deno', 'openapi'])
      })

      assertEquals(array.title, new Present('Tags'))
      assertEquals(array.minItems, new Present(1))
      assertEquals(array.maxItems, new Present(10))
      assertEquals(array.uniqueItems, true)
    })

    await t.step('should handle array of numbers with validation', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Scores'),
        description: new Present('Array of numeric scores'),
        minItems: new Present(0),
        maxItems: new Present(100),
        example: new Present([95, 87, 92, 88]),
        defaultValue: new Present([])
      })

      assertEquals(array.title, new Present('Scores'))
      assertEquals(array.example, new Present([95, 87, 92, 88]))
      assertEquals(array.defaultValue, new Present([]))
    })

    await t.step('should handle array of objects (entities)', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown({ ...fillers.OasUnknown, title: new Present('User') }),
        title: new Present('Users'),
        description: new Present('List of user objects'),
        example: new Present([
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' }
        ])
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.title, 'Users')
      assertExists(result.items)
      const items = result.items as OpenAPIV3.SchemaObject
      assertEquals(items.title, 'User')
      assertEquals(result.example, [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' }
      ])
    })

    await t.step('should handle read-only array response', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Results'),
        description: new Present('Read-only results array'),
        readOnly: true
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.readOnly, true)
      assertEquals(result.writeOnly, undefined)
    })

    await t.step('should handle write-only array input', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Permissions'),
        description: new Present('Write-only permissions array'),
        writeOnly: true
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.writeOnly, true)
      assertEquals(result.readOnly, undefined)
    })

    await t.step('should handle nullable array response', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown(fillers.OasUnknown),
        title: new Present('Optional Items'),
        description: new Present('Array that can be null'),
        nullable: true,
        example: new Present(null)
      })

      const result = toJsonSchema(array, { resolve: false })

      assertEquals(result.nullable, true)
      assertEquals(result.example, null)
    })

    await t.step('should handle paginated results array', () => {
      const array = new OasArray({
        ...fillers.OasArray,
        items: new OasUnknown({ ...fillers.OasUnknown, title: new Present('Item') }),
        title: new Present('Page Items'),
        description: new Present('Paginated array of items'),
        minItems: new Present(0),
        maxItems: new Present(50),
        example: new Present([{ id: 1 }, { id: 2 }, { id: 3 }])
      })

      assertEquals(array.minItems, new Present(0))
      assertEquals(array.maxItems, new Present(50))
      assertEquals(array.example, new Present([{ id: 1 }, { id: 2 }, { id: 3 }]))
    })
  })
})
