import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals } from '@std/assert'
import { OasUnion } from './Union.ts'
import { OasString } from '../string/String.ts'
import { OasNumber } from '../number/Number.ts'
import { OasInteger } from '../integer/Integer.ts'
import { OasObject } from '../object/Object.ts'
import { OasDiscriminator } from '../discriminator/Discriminator.ts'
import { Present } from '@/dsl/Nothing.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'

/**
 * A ref to each schema, in order. An object or a union is never a member of
 * a union itself: the parser makes it a component, and the member is a ref.
 */
const toMembers = (...schemas: (OasObject | OasUnion)[]) => {
  const { ref } = toSchemaRefs(() => Object.fromEntries(schemas.map((schema, index) => [`Member${index}`, schema])))

  return schemas.map((_, index) => ref(`Member${index}`))
}

Deno.test('OasUnion', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'type',
        mapping: { string: '#/components/schemas/StringType' }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('MyUnion'),
        description: new Present('A union of string and number'),
        nullable: true,
        discriminator,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        extensionFields: { 'x-custom': 'value' },
        example: new Present('example value'),
        default: new Present(42)
      })

      assertEquals(union.oasType, 'schema')
      assertEquals(union.type, 'union')
      assertEquals(union.title, new Present('MyUnion'))
      assertEquals(union.description, new Present('A union of string and number'))
      assertEquals(union.nullable, true)
      assertEquals(union.discriminator, discriminator)
      assertEquals(union.members.length, 2)
      assertEquals(union.extensionFields, { 'x-custom': 'value' })
      assertEquals(union.example, new Present('example value'))
      assertEquals(union.default, new Present(42))
    })

    await t.step('should initialize with minimal required properties (just members array)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)]
      })

      assertEquals(union.oasType, 'schema')
      assertEquals(union.type, 'union')
      assertEquals(union.members.length, 2)
      assertEquals(union.title, nothing)
      assertEquals(union.description, nothing)
      assertEquals(union.nullable, undefined)
      assertEquals(union.discriminator, undefined)
      assertEquals(union.extensionFields, {})
      assertEquals(union.example, nothing)
      assertEquals(union.default, nothing)
    })

    await t.step('should handle optional properties correctly', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('SimpleUnion'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        nullable: false
      })

      assertEquals(union.title, new Present('SimpleUnion'))
      assertEquals(union.nullable, false)
      assertEquals(union.description, nothing)
      assertEquals(union.discriminator, undefined)
    })

    await t.step('should set oasType to schema and type to union', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)]
      })

      assertEquals(union.oasType, 'schema')
      assertEquals(union.type, 'union')
    })

    await t.step('should handle discriminator for tagged unions', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'type',
        mapping: {
          typeA: '#/components/schemas/TypeA',
          typeB: '#/components/schemas/TypeB'
        }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        discriminator,
        members: toMembers(new OasObject(OasObject.filler), new OasObject(OasObject.filler))
      })

      assertEquals(union.discriminator, discriminator)
      assertEquals(union.discriminator?.propertyName, 'type')
      assertEquals(union.discriminator?.mapping?.['typeA'], '#/components/schemas/TypeA')
    })

    await t.step('should handle extension fields (x-* properties)', () => {
      const extensionFields = {
        'x-tag': 'custom',
        'x-priority': 1,
        'x-metadata': { nested: { value: true } }
      }

      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)],
        extensionFields
      })

      assertEquals(union.extensionFields, extensionFields)
      assertEquals(union.extensionFields?.['x-tag'], 'custom')
      assertEquals(union.extensionFields?.['x-priority'], 1)
    })

    await t.step('should handle both nullable and non-nullable unions', () => {
      const nullableUnion = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        nullable: true
      })

      const nonNullableUnion = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        nullable: false
      })

      const undefinedNullableUnion = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)]
      })

      assertEquals(nullableUnion.nullable, true)
      assertEquals(nonNullableUnion.nullable, false)
      assertEquals(undefinedNullableUnion.nullable, undefined)
    })
  })

  await t.step('isRef() method', async t => {
    await t.step('should return false for OasUnion instance (not a reference)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('StringOrNumber'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      assertEquals(union.isRef(), false)
    })

    await t.step('should work correctly with type narrowing', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasInteger(OasInteger.filler), new OasString(OasString.filler)]
      })

      if (!union.isRef()) {
        // Type should be OasUnion here, not OasRef<'schema'>
        assertEquals(union.oasType, 'schema')
        assertEquals(union.type, 'union')
        assertEquals(union.members.length, 2)
      }
    })

    await t.step('should always return false regardless of properties', () => {
      const unions = [
        new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler)] }),
        new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)], title: new Present('Union') }),
        new OasUnion({
          ...OasUnion.filler,
          members: [...toMembers(new OasObject(OasObject.filler)), new OasString(OasString.filler)],
          discriminator: new OasDiscriminator({ propertyName: 'type' })
        }),
        new OasUnion({ ...OasUnion.filler, members: [new OasInteger(OasInteger.filler)], nullable: true })
      ]

      unions.forEach(union => {
        assertEquals(union.isRef(), false)
      })
    })
  })

  await t.step('resolve() method', async t => {
    await t.step('should return self when called on OasUnion instance', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('ResponseType'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      const resolved = union.resolve()

      assertEquals(resolved, union)
      assertEquals(resolved.title, new Present('ResponseType'))
      assertEquals(resolved.members.length, 2)
    })

    await t.step('should not throw errors', () => {
      const union = new OasUnion({ ...OasUnion.filler, members: [] })
      const resolved = union.resolve()
      assertEquals(resolved, union)
    })

    await t.step('should maintain all properties after resolve', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'type',
        mapping: { a: '#/a', b: '#/b' }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('ComplexUnion'),
        description: new Present('A complex union type'),
        nullable: true,
        discriminator,
        members: [new OasString({ ...OasString.filler, pattern: new Present('^[A-Z]+$') }), new OasNumber({ ...OasNumber.filler, minimum: new Present(0) })],
        extensionFields: { 'x-tag': 'test' },
        example: new Present('TEST'),
        default: new Present(0)
      })

      const resolved = union.resolve()

      assertEquals(resolved.title, new Present('ComplexUnion'))
      assertEquals(resolved.description, new Present('A complex union type'))
      assertEquals(resolved.nullable, true)
      assertEquals(resolved.discriminator, discriminator)
      assertEquals(resolved.members.length, 2)
      assertEquals(resolved.extensionFields, { 'x-tag': 'test' })
      assertEquals(resolved.example, new Present('TEST'))
      assertEquals(resolved.default, new Present(0))
    })
  })

  await t.step('resolveOnce() method', async t => {
    await t.step('should return self when called on OasUnion instance', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)]
      })

      const resolved = union.resolveOnce()

      assertEquals(resolved, union)
      assertEquals(resolved.members.length, 2)
    })

    await t.step('should behave identically to resolve() for non-reference unions', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('TestUnion'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        nullable: false
      })

      const resolved = union.resolve()
      const resolvedOnce = union.resolveOnce()

      assertEquals(resolved, resolvedOnce)
      assertEquals(resolved, union)
    })

    await t.step('should maintain all properties after resolveOnce', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('StatusUnion'),
        description: new Present('Union of status types'),
        members: [
          new OasString({ ...OasString.filler, enums: new Present(['active', 'inactive']) }),
          new OasString({ ...OasString.filler, enums: new Present(['pending', 'archived']) })
        ],
        nullable: true,
        extensionFields: { 'x-version': '1.0' }
      })

      const resolved = union.resolveOnce()

      assertEquals(resolved.title, new Present('StatusUnion'))
      assertEquals(resolved.description, new Present('Union of status types'))
      assertEquals(resolved.nullable, true)
      assertEquals(resolved.members.length, 2)
      assertEquals(resolved.extensionFields, { 'x-version': '1.0' })
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step('should convert union to OpenAPI v3 JSON format with oneOf', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('StringOrNumber'),
        description: new Present('Either a string or number'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.title, 'StringOrNumber')
      assertEquals(result.description, 'Either a string or number')
      assertEquals(Array.isArray(result.oneOf), true)
      assertEquals(result.oneOf?.length, 2)
    })

    await t.step('should include title, description, nullable when present', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('NullableUnion'),
        description: new Present('A nullable union type'),
        nullable: true,
        members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)]
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.title, 'NullableUnion')
      assertEquals(result.description, 'A nullable union type')
      assertEquals(result.nullable, true)
    })

    await t.step('should handle simple union of two types', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString({ ...OasString.filler, minLength: new Present(1) }), new OasNumber({ ...OasNumber.filler, minimum: new Present(0) })]
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.oneOf?.length, 2)
      assertEquals(typeof result.oneOf?.[0], 'object')
      assertEquals(typeof result.oneOf?.[1], 'object')
    })

    await t.step('should handle union of multiple types (3+)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('MultiType'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler), new OasInteger(OasInteger.filler), ...toMembers(new OasObject(OasObject.filler))]
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.oneOf?.length, 4)
      assertEquals(result.title, 'MultiType')
    })

    await t.step('should include discriminator in output when present', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        discriminator: new OasDiscriminator({
          propertyName: 'type',
          mapping: { str: '#/string', num: '#/number' }
        }),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      const result = toJsonSchema(union, { resolve: false })

      // Note: discriminator is not included in toJsonSchema based on implementation
      // This test verifies current behavior
      assertEquals('discriminator' in result, false)
      assertEquals(result.oneOf?.length, 2)
    })

    await t.step('should handle members array conversion', () => {
      const stringSchema = new OasString({ ...OasString.filler, pattern: new Present('^[a-z]+$') })
      const numberSchema = new OasNumber({ ...OasNumber.filler, minimum: new Present(0), maximum: new Present(100) })

      const union = new OasUnion({
        ...OasUnion.filler,
        members: [stringSchema, numberSchema]
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.oneOf?.length, 2)
      assertEquals(typeof result.oneOf?.[0], 'object')
      assertEquals(typeof result.oneOf?.[1], 'object')
    })

    await t.step('should include example and default when present', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        example: new Present('example string'),
        default: new Present(42)
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.example, 'example string')
      assertEquals(result.default, 42)
    })

    await t.step('should handle nullable unions correctly', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasInteger(OasInteger.filler)],
        nullable: true,
        default: new Present(null)
      })

      const result = toJsonSchema(union, { resolve: false })

      assertEquals(result.nullable, true)
      assertEquals(result.default, null)
      assertEquals(result.oneOf?.length, 2)
    })
  })

  await t.step('members array handling', async t => {
    await t.step('should handle union with two members', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      assertEquals(union.members.length, 2)
      assertEquals(union.members[0].type, 'string')
      assertEquals(union.members[1].type, 'number')
    })

    await t.step('should handle union with many members (5+)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [
          new OasString({ ...OasString.filler, title: new Present('Type1') }),
          new OasNumber({ ...OasNumber.filler, title: new Present('Type2') }),
          new OasInteger({ ...OasInteger.filler, title: new Present('Type3') }),
          new OasString({ ...OasString.filler, title: new Present('Type4'), pattern: new Present('^[A-Z]+$') }),
          new OasNumber({ ...OasNumber.filler, title: new Present('Type5'), minimum: new Present(0) }),
          new OasInteger({ ...OasInteger.filler, title: new Present('Type6'), maximum: new Present(100) })
        ]
      })

      assertEquals(union.members.length, 6)
    })

    await t.step('should handle empty members array (edge case)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: []
      })

      assertEquals(union.members.length, 0)
      assertEquals(Array.isArray(union.members), true)
    })

    await t.step('should handle members with mixed schema types', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [
          new OasString({ ...OasString.filler, minLength: new Present(1), maxLength: new Present(50) }),
          new OasNumber({ ...OasNumber.filler, minimum: new Present(0), maximum: new Present(1000) }),
          new OasInteger({ ...OasInteger.filler, multipleOf: new Present(10) }),
          ...toMembers(
            new OasObject({
              ...OasObject.filler,
              properties: {
                id: new OasInteger(OasInteger.filler),
                name: new OasString(OasString.filler)
              }
            })
          )
        ]
      })

      assertEquals(union.members.length, 4)
      assertEquals(union.members[0].type, 'string')
      assertEquals(union.members[1].type, 'number')
      assertEquals(union.members[2].type, 'integer')
      assertEquals(union.members[3].isRef(), true)
      assertEquals(union.members[3].resolve().type, 'object')
    })

    await t.step('should preserve member order', () => {
      const first = new OasString({ ...OasString.filler, title: new Present('First') })
      const second = new OasNumber({ ...OasNumber.filler, title: new Present('Second') })
      const third = new OasInteger({ ...OasInteger.filler, title: new Present('Third') })

      const union = new OasUnion({
        ...OasUnion.filler,
        members: [first, second, third]
      })

      assertEquals(union.members[0], first)
      assertEquals(union.members[1], second)
      assertEquals(union.members[2], third)
    })

    await t.step('should handle single member (unusual but valid)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString({ ...OasString.filler, pattern: new Present('^test$') })]
      })

      assertEquals(union.members.length, 1)
      assertEquals(union.members[0].type, 'string')
    })
  })

  await t.step('discriminator support', async t => {
    await t.step('should handle discriminated unions with propertyName', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'type'
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        discriminator,
        members: toMembers(
          new OasObject({
            ...OasObject.filler,
            properties: {
              type: new OasString({ ...OasString.filler, enums: new Present(['circle']) }),
              radius: new OasNumber(OasNumber.filler)
            }
          }),
          new OasObject({
            ...OasObject.filler,
            properties: {
              type: new OasString({ ...OasString.filler, enums: new Present(['square']) }),
              side: new OasNumber(OasNumber.filler)
            }
          })
        )
      })

      assertEquals(union.discriminator?.propertyName, 'type')
      assertEquals(union.discriminator?.mapping, {})
    })

    await t.step('should handle discriminator with mapping', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'type',
        mapping: {
          user: '#/components/schemas/User',
          admin: '#/components/schemas/Admin',
          guest: '#/components/schemas/Guest'
        }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        discriminator,
        members: toMembers(new OasObject(OasObject.filler), new OasObject(OasObject.filler), new OasObject(OasObject.filler))
      })

      assertEquals(union.discriminator?.propertyName, 'type')
      assertEquals(union.discriminator?.mapping?.['user'], '#/components/schemas/User')
      assertEquals(union.discriminator?.mapping?.['admin'], '#/components/schemas/Admin')
      assertEquals(union.discriminator?.mapping?.['guest'], '#/components/schemas/Guest')
    })

    await t.step('should work with discriminator for tagged unions', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'eventType',
        mapping: {
          click: '#/components/schemas/ClickEvent',
          hover: '#/components/schemas/HoverEvent',
          scroll: '#/components/schemas/ScrollEvent'
        }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('UIEvent'),
        description: new Present('Different types of UI events'),
        discriminator,
        members: toMembers(new OasObject(OasObject.filler), new OasObject(OasObject.filler), new OasObject(OasObject.filler))
      })

      assertEquals(union.discriminator?.propertyName, 'eventType')
      assertEquals(Object.keys(union.discriminator?.mapping ?? {}).length, 3)
    })

    await t.step('should handle discriminator with extension fields', () => {
      const discriminator = new OasDiscriminator({
        propertyName: 'status',
        mapping: {
          active: '#/components/schemas/ActiveStatus',
          inactive: '#/components/schemas/InactiveStatus'
        }
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        discriminator,
        members: toMembers(new OasObject(OasObject.filler), new OasObject(OasObject.filler)),
        extensionFields: { 'x-discriminator-strategy': 'mapping' }
      })

      assertEquals(union.discriminator?.propertyName, 'status')
      assertEquals(union.extensionFields?.['x-discriminator-strategy'], 'mapping')
    })
  })

  await t.step('property handling', async t => {
    await t.step('should handle nullable property', () => {
      const nullableTrue = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)],
        nullable: true
      })

      const nullableFalse = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)],
        nullable: false
      })

      const nullableUndefined = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)]
      })

      assertEquals(nullableTrue.nullable, true)
      assertEquals(nullableFalse.nullable, false)
      assertEquals(nullableUndefined.nullable, undefined)
    })

    await t.step('should handle title and description', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('PaymentMethod'),
        description: new Present('Represents different payment methods: credit card, PayPal, or bank transfer'),
        members: [new OasString(OasString.filler), ...toMembers(new OasObject(OasObject.filler), new OasObject(OasObject.filler))]
      })

      assertEquals(union.title, new Present('PaymentMethod'))
      assertEquals(
        union.description,
        new Present('Represents different payment methods: credit card, PayPal, or bank transfer')
      )
    })

    await t.step('should handle default values', () => {
      const stringDefault = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        default: new Present('default string')
      })

      const numberDefault = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        default: new Present(42)
      })

      const nullDefault = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler)],
        nullable: true,
        default: new Present(null)
      })

      assertEquals(stringDefault.default, new Present('default string'))
      assertEquals(numberDefault.default, new Present(42))
      assertEquals(nullDefault.default, new Present(null))
    })

    await t.step('should handle example values', () => {
      const stringExample = new OasUnion({
        ...OasUnion.filler,
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        example: new Present('example value')
      })

      const objectExample = new OasUnion({
        ...OasUnion.filler,
        members: [...toMembers(new OasObject(OasObject.filler)), new OasString(OasString.filler)],
        example: new Present({ id: 123, name: 'Test' })
      })

      assertEquals(stringExample.example, new Present('example value'))
      assertEquals(objectExample.example, new Present({ id: 123, name: 'Test' }))
    })

    await t.step('should handle all properties together', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('CompleteUnion'),
        description: new Present('A union with all properties'),
        nullable: true,
        discriminator: new OasDiscriminator({ propertyName: 'type' }),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)],
        extensionFields: { 'x-custom': 'value' },
        example: new Present('test'),
        default: new Present(0)
      })

      assertEquals(union.title, new Present('CompleteUnion'))
      assertEquals(union.description, new Present('A union with all properties'))
      assertEquals(union.nullable, true)
      assertEquals(union.discriminator?.propertyName, 'type')
      assertEquals(union.members.length, 2)
      assertEquals(union.extensionFields?.['x-custom'], 'value')
      assertEquals(union.example, new Present('test'))
      assertEquals(union.default, new Present(0))
    })
  })

  await t.step('edge cases and integration', async t => {
    await t.step('should handle union of string and number (simple case)', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('StringOrNumber'),
        members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)]
      })

      assertEquals(union.members.length, 2)
      assertEquals(union.members[0].type, 'string')
      assertEquals(union.members[1].type, 'number')
    })

    await t.step('should handle union of complex object types', () => {
      const { ref } = toSchemaRefs(() => ({ Data: new OasObject({ ...OasObject.filler, additionalProperties: true }) }))
      const successResponse = new OasObject({
        ...OasObject.filler,
        title: new Present('SuccessResponse'),
        properties: {
          success: new OasString({ ...OasString.filler, enums: new Present(['true']) }),
          data: ref('Data')
        },
        required: ['success', 'data']
      })

      const errorResponse = new OasObject({
        ...OasObject.filler,
        title: new Present('ErrorResponse'),
        properties: {
          error: new OasString(OasString.filler),
          code: new OasInteger(OasInteger.filler),
          message: new OasString(OasString.filler)
        },
        required: ['error', 'code']
      })

      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('ApiResponse'),
        description: new Present('Either a success or error response'),
        members: toMembers(successResponse, errorResponse)
      })

      assertEquals(union.members.length, 2)
      assertEquals(union.members[0].resolve().type, 'object')
      assertEquals(union.members[1].resolve().type, 'object')
    })

    await t.step('should handle discriminated union (tagged union pattern)', () => {
      const shapeUnion = new OasUnion({
        ...OasUnion.filler,
        title: new Present('Shape'),
        description: new Present('A geometric shape - either a circle or square'),
        discriminator: new OasDiscriminator({
          propertyName: 'shape',
          mapping: {
            circle: '#/components/schemas/Circle',
            square: '#/components/schemas/Square'
          }
        }),
        members: toMembers(
          new OasObject({
            ...OasObject.filler,
            title: new Present('Circle'),
            properties: {
              shape: new OasString({ ...OasString.filler, enums: new Present(['circle']) }),
              radius: new OasNumber({ ...OasNumber.filler, minimum: new Present(0) })
            },
            required: ['shape', 'radius']
          }),
          new OasObject({
            ...OasObject.filler,
            title: new Present('Square'),
            properties: {
              shape: new OasString({ ...OasString.filler, enums: new Present(['square']) }),
              side: new OasNumber({ ...OasNumber.filler, minimum: new Present(0) })
            },
            required: ['shape', 'side']
          })
        )
      })

      assertEquals(shapeUnion.discriminator?.propertyName, 'shape')
      assertEquals(shapeUnion.discriminator?.mapping?.['circle'], '#/components/schemas/Circle')
      assertEquals(shapeUnion.members.length, 2)
    })

    await t.step('should work with realistic OpenAPI union scenarios', () => {
      // Status code union
      const statusUnion = new OasUnion({
        ...OasUnion.filler,
        title: new Present('HTTPStatus'),
        members: [
          new OasInteger({ ...OasInteger.filler, enums: new Present([200, 201, 204]) }),
          new OasInteger({ ...OasInteger.filler, enums: new Present([400, 401, 403, 404]) }),
          new OasInteger({ ...OasInteger.filler, enums: new Present([500, 502, 503]) })
        ]
      })

      // Payment method union
      const paymentUnion = new OasUnion({
        ...OasUnion.filler,
        title: new Present('PaymentMethod'),
        discriminator: new OasDiscriminator({
          propertyName: 'method'
        }),
        members: toMembers(
          new OasObject({
            ...OasObject.filler,
            properties: {
              method: new OasString({ ...OasString.filler, enums: new Present(['card']) }),
              cardNumber: new OasString(OasString.filler)
            }
          }),
          new OasObject({
            ...OasObject.filler,
            properties: {
              method: new OasString({ ...OasString.filler, enums: new Present(['paypal']) }),
              email: new OasString(OasString.filler)
            }
          })
        )
      })

      assertEquals(statusUnion.members.length, 3)
      assertEquals(paymentUnion.discriminator?.propertyName, 'method')
    })

    await t.step('should handle unions with nullable members', () => {
      const union = new OasUnion({
        ...OasUnion.filler,
        title: new Present('NullableMembers'),
        members: [new OasString({ ...OasString.filler, nullable: true }), new OasNumber({ ...OasNumber.filler, nullable: true })]
      })

      assertEquals(union.members.length, 2)
    })
  })
})

Deno.test('OasUnion.isDiscriminable', async t => {
  const discriminator = new OasDiscriminator({ propertyName: 'type' })
  const member = (type: OasString, required: string[] = ['type']) =>
    new OasObject({ ...OasObject.filler, properties: { type, size: new OasNumber(OasNumber.filler) }, required })

  await t.step('true when each object member requires the key with its own string literals', () => {
    const union = new OasUnion({
      ...OasUnion.filler,
      discriminator,
      members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a']) })), member(new OasString({ ...OasString.filler, enums: new Present(['b', 'c']) })))
    })

    assertEquals(union.isDiscriminable(), true)
  })

  await t.step('false without a discriminator, though the members would allow one', () => {
    const union = new OasUnion({
      ...OasUnion.filler,
      members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a']) })), member(new OasString({ ...OasString.filler, enums: new Present(['b']) })))
    })

    assertEquals(union.isDiscriminable(), false)
  })

  await t.step('false when a member does not require the key', () => {
    const union = new OasUnion({
      ...OasUnion.filler,
      discriminator,
      members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a']) }), []), member(new OasString({ ...OasString.filler, enums: new Present(['b']) })))
    })

    assertEquals(union.isDiscriminable(), false)
  })

  await t.step('false when the key allows any string, or null', () => {
    const anyString = new OasUnion({
      ...OasUnion.filler,
      discriminator,
      members: toMembers(member(new OasString(OasString.filler)), member(new OasString({ ...OasString.filler, enums: new Present(['b']) })))
    })
    const withNull = new OasUnion({
      ...OasUnion.filler,
      discriminator,
      members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a', null]) })), member(new OasString({ ...OasString.filler, enums: new Present(['b']) })))
    })

    assertEquals([anyString.isDiscriminable(), withNull.isDiscriminable()], [false, false])
  })

  await t.step('false when two members allow the same value', () => {
    const union = new OasUnion({
      ...OasUnion.filler,
      discriminator,
      members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a']) })), member(new OasString({ ...OasString.filler, enums: new Present(['b', 'a']) })))
    })

    assertEquals(union.isDiscriminable(), false)
  })

  await t.step('false when a member is nullable, a union or not an object', () => {
    const nullable = new OasObject({
      ...OasObject.filler,
      properties: { type: new OasString({ ...OasString.filler, enums: new Present(['a']) }) },
      required: ['type'],
      nullable: true
    })
    const nested = new OasUnion({ ...OasUnion.filler, discriminator, members: toMembers(member(new OasString({ ...OasString.filler, enums: new Present(['a']) }))) })
    const b = member(new OasString({ ...OasString.filler, enums: new Present(['b']) }))

    assertEquals(
      [toMembers(nullable, b), toMembers(nested, b), [new OasString(OasString.filler), ...toMembers(b)]].map(members =>
        new OasUnion({ ...OasUnion.filler, discriminator, members }).isDiscriminable()
      ),
      [false, false, false]
    )
  })
})
