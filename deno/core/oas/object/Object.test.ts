import { toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertStrictEquals } from '@std/assert'
import { OasObject, type OasObjectFields, type AddPropertyArgs } from './Object.ts'
import { toAdditionalProperties } from './toAdditionalProperties.ts'
import { toWrittenAdditionalProperties } from '@/oas/object/writtenAdditionalProperties.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasString } from '../string/String.ts'
import { OasNumber } from '../number/Number.ts'
import { OasInteger } from '../integer/Integer.ts'
import { OasBoolean } from '../boolean/Boolean.ts'
import type { RefName } from '@/types/RefName.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'
import { fillers } from '@/testing/mod.ts'

const mockOptions: ToJsonSchemaOptions = { resolve: false }

/** The fields of an object whose document writes `additionalProperties` as this boolean. */
const toWritten = (written: boolean) =>
  toAdditionalProperties({ written: new Present(written), stackTrail: new StackTrail([]) })

/** What the ref at a position resolves to. */
const toResolved = (value: unknown): unknown =>
  value instanceof OasRef ? value.resolve() : undefined

Deno.test('OasObject', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('User'),
        description: new Present('A user object'),
        properties: {
          id: new OasString(fillers.OasString),
          name: new OasString(fillers.OasString)
        },
        required: ['id'],
        additionalProperties: nothing,
        nullable: false,
        maxProperties: new Present(10),
        minProperties: new Present(1),
        example: new Present({ id: '123', name: 'John' }),
        default: new Present({ id: '0', name: 'Guest' }),
        readOnly: true,
        writeOnly: false,
        deprecated: true,
        extensionFields: { 'x-custom': 'value' },
        enums: new Present([{ status: 'active' }, { status: 'inactive' }])
      })

      assertEquals(obj.oasType, 'schema')
      assertEquals(obj.type, 'object')
      assertEquals(obj.title, new Present('User'))
      assertEquals(obj.description, new Present('A user object'))
      assertEquals(Object.keys(obj.properties ?? {}).length, 2)
      assertEquals(obj.required, ['id'])
      assertEquals(obj.additionalProperties, nothing)
      assertEquals(obj.nullable, false)
      assertEquals(obj.maxProperties, new Present(10))
      assertEquals(obj.minProperties, new Present(1))
      assertEquals(obj.example, new Present({ id: '123', name: 'John' }))
      assertEquals(obj.default, new Present({ id: '0', name: 'Guest' }))
      assertEquals(obj.readOnly, true)
      assertEquals(obj.writeOnly, false)
      assertEquals(obj.deprecated, true)
      assertEquals(obj.extensionFields, { 'x-custom': 'value' })
      assertEquals(omitNothing(obj.enums)?.length, 2)
    })

    await t.step('should initialize with minimal/empty fields', () => {
      const obj = new OasObject(fillers.OasObject)

      assertEquals(obj.oasType, 'schema')
      assertEquals(obj.type, 'object')
      assertEquals(obj.title, nothing)
      assertEquals(obj.description, nothing)
      assertEquals(obj.properties, {})
      assertEquals(obj.required, [])
      assertEquals(obj.additionalProperties, nothing)
      assertEquals(obj.nullable, false)
      assertEquals(obj.extensionFields, {})
    })

    await t.step('should initialize with nullable=true', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true,
        default: new Present(null),
        example: new Present(null),
        enums: new Present([{ status: 'active' }, null])
      })

      assertEquals(obj.nullable, true)
      assertEquals(obj.default, new Present(null))
      assertEquals(obj.example, new Present(null))
      assertEquals(obj.enums, new Present([{ status: 'active' }, null]))
    })

    await t.step('should initialize with nullable=false', () => {
      const obj = new OasObject<false>({
        ...fillers.OasObject,
        nullable: false,
        default: new Present({ value: 'test' }),
        example: new Present({ value: 'example' })
      })

      assertEquals(obj.nullable, false)
      assertEquals(obj.default, new Present({ value: 'test' }))
      assertEquals(obj.example, new Present({ value: 'example' }))
    })

    await t.step('should initialize properties with various schema types', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          name: new OasString(fillers.OasString),
          age: new OasInteger(fillers.OasInteger),
          score: new OasNumber(fillers.OasNumber),
          active: new OasBoolean(fillers.OasBoolean)
        }
      })

      assertEquals(Object.keys(obj.properties ?? {}).length, 4)
      assert(obj.properties?.name instanceof OasString)
      assert(obj.properties?.age instanceof OasInteger)
      assert(obj.properties?.score instanceof OasNumber)
      assert(obj.properties?.active instanceof OasBoolean)
    })

    await t.step('should initialize with empty properties and required arrays', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {},
        required: []
      })

      assertEquals(obj.properties, {})
      assertEquals(obj.required, [])
    })

    await t.step('should initialize with extension fields', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        extensionFields: {
          'x-internal': true,
          'x-custom-field': 'custom value',
          'x-metadata': { key: 'value' }
        }
      })

      assertEquals(obj.extensionFields?.['x-internal'], true)
      assertEquals(obj.extensionFields?.['x-custom-field'], 'custom value')
      assertEquals(obj.extensionFields?.['x-metadata'], { key: 'value' })
    })

    await t.step('should initialize with complex nested schema properties', () => {
      const { schemas, ref } = toSchemaRefs(() => ({
        User: new OasObject({
          ...fillers.OasObject,
          properties: {
            name: new OasString(fillers.OasString),
            email: new OasString(fillers.OasString)
          }
        }),
        Tags: new OasObject({
          ...fillers.OasObject,
          additionalProperties: new Present(new OasString(fillers.OasString))
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          user: ref('User'),
          tags: ref('Tags')
        }
      })

      assertEquals(Object.keys(obj.properties ?? {}).length, 2)
      assertStrictEquals(toResolved(obj.properties?.user), schemas.User)
      assertStrictEquals(toResolved(obj.properties?.tags), schemas.Tags)
    })

    await t.step('should initialize with nested object properties', () => {
      const { schemas, ref } = toSchemaRefs(() => ({
        Nested: new OasObject({
          ...fillers.OasObject,
          properties: {
            innerField: new OasString(fillers.OasString)
          }
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          nested: ref('Nested')
        }
      })

      assertEquals(Object.keys(obj.properties ?? {}).length, 1)
      assertStrictEquals(toResolved(obj.properties?.nested), schemas.Nested)
    })

    await t.step('should initialize with validation constraints', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        maxProperties: new Present(5),
        minProperties: new Present(1),
        required: ['id', 'name']
      })

      assertEquals(obj.maxProperties, new Present(5))
      assertEquals(obj.minProperties, new Present(1))
      assertEquals(obj.required, ['id', 'name'])
    })
  })

  await t.step('OasObject.empty() static factory', async t => {
    await t.step('should create proper empty object', () => {
      const obj = OasObject.empty()

      assertEquals(obj.oasType, 'schema')
      assertEquals(obj.type, 'object')
      assertEquals(obj.properties, {})
      assertEquals(obj.required, [])
      assertEquals(obj.nullable, false)
    })

    await t.step('should return non-nullable object', () => {
      const obj = OasObject.empty()

      assertEquals(obj.nullable, false)
    })

    await t.step('should have empty properties and required arrays', () => {
      const obj = OasObject.empty()

      assertEquals(Object.keys(obj.properties ?? {}).length, 0)
      assertEquals(obj.required?.length, 0)
    })
  })

  await t.step('addProperty() method', async t => {
    await t.step('should add property without required flag', () => {
      const obj = OasObject.empty()
      const result = obj.addProperty({
        name: 'username',
        schema: new OasString(fillers.OasString)
      })

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assert(result.properties?.username instanceof OasString)
      assertEquals(result.required, [])
    })

    await t.step('should add property with required=true', () => {
      const obj = OasObject.empty()
      const result = obj.addProperty({
        name: 'userId',
        schema: new OasString(fillers.OasString),
        required: true
      })

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.required, ['userId'])
    })

    await t.step('should add property with required=false', () => {
      const obj = OasObject.empty()
      const result = obj.addProperty({
        name: 'optionalField',
        schema: new OasString(fillers.OasString),
        required: false
      })

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.required, [])
    })

    await t.step('should chain multiple addProperty calls', () => {
      const result = OasObject.empty()
        .addProperty({ name: 'id', schema: new OasInteger(fillers.OasInteger), required: true })
        .addProperty({ name: 'name', schema: new OasString(fillers.OasString), required: true })
        .addProperty({ name: 'age', schema: new OasInteger(fillers.OasInteger), required: false })

      assertEquals(Object.keys(result.properties ?? {}).length, 3)
      assertEquals(result.required, ['id', 'name'])
    })

    await t.step('should return same instance when schema is undefined', () => {
      const obj = OasObject.empty()
      const result = obj.addProperty({
        name: 'test',
        schema: undefined
      })

      assertStrictEquals(result, obj)
    })

    await t.step('should return new instance (immutability)', () => {
      const obj = OasObject.empty()
      const result = obj.addProperty({
        name: 'field',
        schema: new OasString(fillers.OasString)
      })

      assert(result !== obj)
      assertEquals(Object.keys(obj.properties ?? {}).length, 0)
      assertEquals(Object.keys(result.properties ?? {}).length, 1)
    })

    await t.step('should preserve existing properties', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          existing: new OasString(fillers.OasString)
        },
        required: ['existing']
      })

      const result = obj.addProperty({
        name: 'newField',
        schema: new OasNumber(fillers.OasNumber),
        required: true
      })

      assertEquals(Object.keys(result.properties ?? {}).length, 2)
      assert(result.properties?.existing instanceof OasString)
      assert(result.properties?.newField instanceof OasNumber)
      assertEquals(result.required, ['existing', 'newField'])
    })

    await t.step('should preserve other object properties when adding', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('TestObject'),
        description: new Present('Test description'),
        ...toWritten(false),
        nullable: false,
        extensionFields: { 'x-custom': 'value' }
      })

      const result = obj.addProperty({
        name: 'field',
        schema: new OasString(fillers.OasString)
      })

      assertEquals(result.title, new Present('TestObject'))
      assertEquals(result.description, new Present('Test description'))
      assertEquals(toWrittenAdditionalProperties(result), new Present(false))
      assertEquals(result.nullable, false)
      assertEquals(result.extensionFields, { 'x-custom': 'value' })
    })
  })

  await t.step('removeProperty() method', async t => {
    await t.step('should remove existing property', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          field1: new OasString(fillers.OasString),
          field2: new OasNumber(fillers.OasNumber)
        }
      })

      const result = obj.removeProperty('field1')

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.properties?.field1, undefined)
      assert(result.properties?.field2 instanceof OasNumber)
    })

    await t.step('should return same instance for non-existent property', () => {
      const obj = OasObject.empty()
      const result = obj.removeProperty('nonExistent')

      assertStrictEquals(result, obj)
    })

    await t.step('should remove required property and update required array', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          id: new OasString(fillers.OasString),
          name: new OasString(fillers.OasString)
        },
        required: ['id', 'name']
      })

      const result = obj.removeProperty('id')

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.required, ['name'])
    })

    await t.step('should remove non-required property without affecting required array', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          id: new OasString(fillers.OasString),
          optional: new OasString(fillers.OasString)
        },
        required: ['id']
      })

      const result = obj.removeProperty('optional')

      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.required, ['id'])
    })

    await t.step('should return new instance (immutability)', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          field: new OasString(fillers.OasString)
        }
      })

      const result = obj.removeProperty('field')

      assert(result !== obj)
      assertEquals(Object.keys(obj.properties ?? {}).length, 1)
      assertEquals(Object.keys(result.properties ?? {}).length, 0)
    })

    await t.step('should preserve other properties when removing', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('TestObject'),
        description: new Present('Test description'),
        properties: {
          field1: new OasString(fillers.OasString),
          field2: new OasString(fillers.OasString)
        },
        ...toWritten(false),
        nullable: false,
        extensionFields: { 'x-custom': 'value' }
      })

      const result = obj.removeProperty('field1')

      assertEquals(result.title, new Present('TestObject'))
      assertEquals(result.description, new Present('Test description'))
      assertEquals(toWrittenAdditionalProperties(result), new Present(false))
      assertEquals(result.nullable, false)
      assertEquals(result.extensionFields, { 'x-custom': 'value' })
    })
  })

  await t.step('isRef() method', async t => {
    await t.step('should always return false', () => {
      const obj1 = OasObject.empty()
      const obj2 = new OasObject({ ...fillers.OasObject, title: new Present('Test') })
      const obj3 = new OasObject({ ...fillers.OasObject, nullable: true })

      assertEquals(obj1.isRef(), false)
      assertEquals(obj2.isRef(), false)
      assertEquals(obj3.isRef(), false)
    })

    await t.step('should return false for objects with properties', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          field: new OasString(fillers.OasString)
        }
      })

      assertEquals(obj.isRef(), false)
    })
  })

  await t.step('resolve() method', async t => {
    await t.step('should return itself', () => {
      const obj = new OasObject({ ...fillers.OasObject, title: new Present('Test') })
      const result = obj.resolve()

      assertStrictEquals(result, obj)
    })

    await t.step('should maintain properties after resolve', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('User'),
        properties: {
          id: new OasString(fillers.OasString)
        }
      })

      const result = obj.resolve()

      assertEquals(result.title, new Present('User'))
      assertEquals(Object.keys(result.properties ?? {}).length, 1)
    })
  })

  await t.step('resolveOnce() method', async t => {
    await t.step('should return itself', () => {
      const obj = new OasObject({ ...fillers.OasObject, description: new Present('Test object') })
      const result = obj.resolveOnce()

      assertStrictEquals(result, obj)
    })

    await t.step('should maintain properties after resolveOnce', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        description: new Present('User object'),
        properties: {
          name: new OasString(fillers.OasString)
        },
        required: ['name']
      })

      const result = obj.resolveOnce()

      assertEquals(result.description, new Present('User object'))
      assertEquals(Object.keys(result.properties ?? {}).length, 1)
      assertEquals(result.required, ['name'])
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step('should convert basic object with properties', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('User'),
        description: new Present('A user object'),
        properties: {
          id: new OasString(fillers.OasString),
          name: new OasString(fillers.OasString)
        }
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.type, 'object')
      assertEquals(json.title, 'User')
      assertEquals(json.description, 'A user object')
      assertEquals(Object.keys(json.properties ?? {}).length, 2)
      assertEquals(json.additionalProperties, false)
    })

    await t.step('should handle additionalProperties as boolean true', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        ...toWritten(true)
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.additionalProperties, true)
    })

    await t.step('should handle additionalProperties as boolean false', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        ...toWritten(false)
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.additionalProperties, false)
    })

    await t.step('should handle additionalProperties as schema', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        additionalProperties: new Present(new OasString(fillers.OasString))
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(typeof json.additionalProperties, 'object')
      assertEquals((json.additionalProperties as any).type, 'string')
    })

    await t.step('should default additionalProperties to false when undefined', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          id: new OasString(fillers.OasString)
        }
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.additionalProperties, false)
    })

    await t.step('should default additionalProperties to false when null', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          id: new OasString(fillers.OasString)
        },
        additionalProperties: null as any
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.additionalProperties, false)
    })

    await t.step('should include required fields', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          id: new OasString(fillers.OasString),
          name: new OasString(fillers.OasString)
        },
        required: ['id', 'name']
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.required, ['id', 'name'])
    })

    await t.step('should include min/max properties constraints', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        minProperties: new Present(1),
        maxProperties: new Present(10)
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.minProperties, 1)
      assertEquals(json.maxProperties, 10)
    })

    await t.step('should include nullable flag', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.nullable, true)
    })

    await t.step('should include example value', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        example: new Present({ id: '123', name: 'John' })
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.example, { id: '123', name: 'John' })
    })

    await t.step('should include enums', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        enums: new Present([{ status: 'active' }, { status: 'inactive' }])
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.enum, [{ status: 'active' }, { status: 'inactive' }])
    })

    await t.step('should exclude extensionFields from JSON schema', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        extensionFields: {
          'x-custom': 'value',
          'x-internal': true
        }
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.hasOwnProperty('extensionFields'), false)
      assertEquals((json as any)['x-custom'], undefined)
      assertEquals((json as any)['x-internal'], undefined)
    })

    await t.step('should include readOnly and deprecated flags', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        readOnly: true,
        deprecated: true
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.readOnly, true)
      assertEquals(json.deprecated, true)
    })

    await t.step('should handle undefined properties', () => {
      const obj = new OasObject(fillers.OasObject)

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.type, 'object')
      assertEquals(json.properties, undefined)
      assertEquals(json.required, undefined)
    })

    await t.step('should handle empty properties object', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {}
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.properties, undefined)
    })
  })

  await t.step('property handling', async t => {
    await t.step('should handle properties with various schema types', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          stringField: new OasString(fillers.OasString),
          numberField: new OasNumber(fillers.OasNumber),
          integerField: new OasInteger(fillers.OasInteger),
          booleanField: new OasBoolean(fillers.OasBoolean)
        }
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals((json.properties as any).stringField.type, 'string')
      assertEquals((json.properties as any).numberField.type, 'number')
      assertEquals((json.properties as any).integerField.type, 'integer')
      assertEquals((json.properties as any).booleanField.type, 'boolean')
    })

    await t.step('should handle nested object properties in toJsonSchema', () => {
      const { ref } = toSchemaRefs(() => ({
        Nested: new OasObject({
          ...fillers.OasObject,
          properties: {
            innerField: new OasString(fillers.OasString)
          }
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          nested: ref('Nested')
        }
      })

      assertEquals(toJsonSchema(obj, mockOptions).properties, { nested: { $ref: '#/components/schemas/Nested' } })
      assertEquals((toJsonSchema(obj, { resolve: true }).properties as any).nested.type, 'object')
    })

    await t.step('should handle complex nested object properties', () => {
      const { ref } = toSchemaRefs(() => ({
        Address: new OasObject({
          ...fillers.OasObject,
          properties: {
            street: new OasString(fillers.OasString),
            city: new OasString(fillers.OasString)
          },
          required: ['street']
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          address: ref('Address')
        }
      })

      const json = toJsonSchema(obj, { resolve: true })

      assertEquals((json.properties as any).address.type, 'object')
      assertEquals(Object.keys((json.properties as any).address.properties).length, 2)
      assertEquals((json.properties as any).address.required, ['street'])
    })

    await t.step('should handle empty properties object', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {}
      })

      assertEquals(Object.keys(obj.properties ?? {}).length, 0)
    })

    await t.step('should handle additionalProperties as boolean', () => {
      const obj1 = new OasObject({ ...fillers.OasObject, ...toWritten(true) })
      const obj2 = new OasObject({ ...fillers.OasObject, ...toWritten(false) })

      assertEquals(obj1.additionalProperties.map(({ type }) => type).valueOr(undefined), 'unknown')
      assertEquals(obj2.additionalProperties, nothing)
    })

    await t.step('should handle additionalProperties as schema', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        additionalProperties: new Present(new OasString({ ...fillers.OasString, minLength: new Present(1) }))
      })

      assert(obj.additionalProperties.valueOr(undefined) instanceof OasString)
    })

    await t.step('should handle additionalProperties as nested object', () => {
      const { schemas, ref } = toSchemaRefs(() => ({
        Value: new OasObject({
          ...fillers.OasObject,
          properties: {
            value: new OasString(fillers.OasString)
          }
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        additionalProperties: new Present(ref('Value'))
      })

      assertStrictEquals(toResolved(obj.additionalProperties.valueOr(undefined)), schemas.Value)
    })
  })

  await t.step('nullable type support', async t => {
    await t.step('should allow null default when nullable=true', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true,
        default: new Present(null)
      })

      assertEquals(obj.nullable, true)
      assertEquals(obj.default, new Present(null))
    })

    await t.step('should allow null example when nullable=true', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true,
        example: new Present(null)
      })

      assertEquals(obj.nullable, true)
      assertEquals(obj.example, new Present(null))
    })

    await t.step('should allow null in enums when nullable=true', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true,
        enums: new Present([{ status: 'active' }, null])
      })

      assertEquals(obj.nullable, true)
      assertEquals(obj.enums, new Present([{ status: 'active' }, null]))
    })

    await t.step('should not allow null when nullable=false', () => {
      const obj = new OasObject<false>({
        ...fillers.OasObject,
        nullable: false,
        default: new Present({ value: 'test' }),
        example: new Present({ value: 'example' })
      })

      assertEquals(obj.nullable, false)
      assertEquals(obj.default, new Present({ value: 'test' }))
      assertEquals(obj.example, new Present({ value: 'example' }))
    })

    await t.step('should handle nullable in toJsonSchema', () => {
      const objNullable = new OasObject<true>({ ...fillers.OasObject, nullable: true })
      const objNotNullable = new OasObject<false>({ ...fillers.OasObject, nullable: false })

      const jsonNullable = toJsonSchema(objNullable, mockOptions)
      const jsonNotNullable = toJsonSchema(objNotNullable, mockOptions)

      assertEquals(jsonNullable.nullable, true)
      assertEquals(jsonNotNullable.nullable, false)
    })

    await t.step('should handle undefined properties when nullable=true', () => {
      const obj = new OasObject<true>({
        ...fillers.OasObject,
        nullable: true,
        properties: undefined
      })

      assertEquals(obj.nullable, true)
      assertEquals(obj.properties, {})
    })
  })

  await t.step('edge cases and integration', async t => {
    await t.step('should handle empty object with no properties', () => {
      const obj = new OasObject(fillers.OasObject)

      assertEquals(obj.oasType, 'schema')
      assertEquals(obj.type, 'object')
      assertEquals(obj.properties, {})
    })

    await t.step('should handle object with only extension fields', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        extensionFields: {
          'x-custom': 'value',
          'x-metadata': { key: 'value' }
        }
      })

      assertEquals(obj.extensionFields?.['x-custom'], 'value')
      assertEquals(obj.extensionFields?.['x-metadata'], { key: 'value' })
    })

    await t.step('should handle complex nested object structures', () => {
      const { schemas, ref } = toSchemaRefs(ref => ({
        User: new OasObject({
          ...fillers.OasObject,
          properties: {
            profile: ref('Profile')
          }
        }),
        Profile: new OasObject({
          ...fillers.OasObject,
          properties: {
            avatar: new OasString(fillers.OasString)
          }
        })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          user: ref('User')
        }
      })

      assertStrictEquals(toResolved(obj.properties?.user), schemas.User)
      assertStrictEquals(toResolved(schemas.User.properties?.profile), schemas.Profile)
    })

    await t.step('should handle record-style objects with additionalProperties', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        title: new Present('StringMap'),
        additionalProperties: new Present(new OasString(fillers.OasString)),
        minProperties: new Present(1)
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.title, 'StringMap')
      assertEquals(typeof json.additionalProperties, 'object')
      assertEquals(json.minProperties, 1)
    })

    await t.step('should handle mixed property types', () => {
      const { schemas, ref } = toSchemaRefs(() => ({
        Nested: new OasObject({ ...fillers.OasObject, properties: { field: new OasNumber(fillers.OasNumber) } })
      }))
      const obj = new OasObject({
        ...fillers.OasObject,
        properties: {
          stringField: new OasString(fillers.OasString),
          numberField: new OasNumber(fillers.OasNumber),
          nested: ref('Nested')
        }
      })

      assertEquals(Object.keys(obj.properties ?? {}).length, 3)
      assert(obj.properties?.stringField instanceof OasString)
      assert(obj.properties?.numberField instanceof OasNumber)
      assertStrictEquals(toResolved(obj.properties?.nested), schemas.Nested)
    })

    await t.step('should handle all validation constraints together', () => {
      const obj = new OasObject({
        ...fillers.OasObject,
        minProperties: new Present(1),
        maxProperties: new Present(10),
        required: ['id', 'name'],
        ...toWritten(false)
      })

      const json = toJsonSchema(obj, mockOptions)

      assertEquals(json.minProperties, 1)
      assertEquals(json.maxProperties, 10)
      assertEquals(json.required, ['id', 'name'])
      assertEquals(json.additionalProperties, false)
    })

    await t.step('should handle complete object lifecycle', () => {
      const obj1 = OasObject.empty()

      const obj2 = obj1.addProperty({
        name: 'id',
        schema: new OasString(fillers.OasString),
        required: true
      })

      const obj3 = obj2.addProperty({
        name: 'name',
        schema: new OasString(fillers.OasString),
        required: true
      })

      const obj4 = obj3.addProperty({
        name: 'temp',
        schema: new OasString(fillers.OasString),
        required: false
      })

      const obj5 = obj4.removeProperty('temp')

      assertEquals(Object.keys(obj5.properties ?? {}).length, 2)
      assertEquals(obj5.required, ['id', 'name'])

      const json = toJsonSchema(obj5, mockOptions)
      assertEquals(json.type, 'object')
      assertEquals(Object.keys(json.properties ?? {}).length, 2)
      assertEquals(json.required, ['id', 'name'])
    })

    await t.step('should maintain oasType and type throughout lifecycle', () => {
      let obj = OasObject.empty()
        .addProperty({ name: 'field1', schema: new OasString(fillers.OasString) })
        .addProperty({ name: 'field2', schema: new OasNumber(fillers.OasNumber) })
        .removeProperty('field1')

      assertEquals(obj.oasType, 'schema')
      assertEquals(obj.type, 'object')

      const resolved = obj.resolve()
      assertEquals(resolved.oasType, 'schema')
      assertEquals(resolved.type, 'object')
    })
  })
})
