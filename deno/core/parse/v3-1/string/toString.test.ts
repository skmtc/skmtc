import { nothing } from '@/dsl/Nothing.ts'
import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toString, toParsedString } from './toString.ts'
import { assertEquals, assertExists } from '@std/assert'
import { OasString } from '@/oas/string/String.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { spy } from '@std/testing/mock'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('toString', async t => {
  await t.step('minimal schema', async t => {
    await t.step('should return empty OasString for basic string type', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = { type: 'string' }
      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString, new OasString(fillers.OasString))
    })
  })

  await t.step('nullable handling', async t => {
    await t.step('should handle nullable: true', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        nullable: true,
        description: 'A nullable string'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.nullable, true)
      assertEquals(oasString.description, new Present('A nullable string'))
    })

    await t.step('should handle nullable: false', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        nullable: false,
        description: 'A non-nullable string'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.nullable, false)
      assertEquals(oasString.description, new Present('A non-nullable string'))
    })

    await t.step('should handle missing nullable property', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        description: 'A string without nullable'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.nullable, undefined)
    })
  })

  await t.step('example handling', async t => {
    await t.step('should preserve valid string example', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        example: 'test example'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.example, new Present('test example'))
    })

    await t.step('should allow null example when nullable is true', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        nullable: true,
        example: null
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.example, new Present(null))
    })

    await t.step('should remove invalid example and log warning', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema = {
        type: 'string',
        example: 123
      } as unknown as OpenAPIV3.SchemaObject

      const contextSpy = spy(mockParseContext, 'logIssue')

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext as ParseContextType
      })

      assertEquals(oasString.example, nothing)
      // Verify logIssue was called with example error
      assertEquals(contextSpy.calls.length >= 1, true)

      contextSpy.restore()
    })

    await t.step('should handle undefined example', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.example, nothing)
    })
  })

  await t.step('enum handling', async t => {
    await t.step('should preserve valid string enums', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        enum: ['active', 'inactive', 'pending']
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.enums, new Present(['active', 'inactive', 'pending']))
    })

    await t.step('should allow null in enums when nullable is true', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        nullable: true,
        enum: ['active', null, 'inactive']
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.enums, new Present(['active', null, 'inactive']))
    })

    await t.step('should remove invalid enum and log warning', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema = {
        type: 'string',
        enum: ['valid', 123, 'another']
      } as unknown as OpenAPIV3.SchemaObject

      const contextSpy = spy(mockParseContext, 'logIssue')

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext as ParseContextType
      })

      assertEquals(oasString.enums, nothing)
      // Verify logIssue was called
      assertEquals(contextSpy.calls.length >= 1, true)

      contextSpy.restore()
    })
  })

  await t.step('default value handling', async t => {
    await t.step('should preserve valid string default', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        default: 'default value'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.default, new Present('default value'))
    })

    await t.step('should allow null default when nullable is true', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        nullable: true,
        default: null
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.default, new Present(null))
    })

    await t.step('should remove invalid default and log warning', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema = {
        type: 'string',
        default: 456
      } as unknown as OpenAPIV3.SchemaObject

      const contextSpy = spy(mockParseContext, 'logIssue')

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext as ParseContextType
      })

      assertEquals(oasString.default, nothing)
      // Verify logIssue was called
      assertEquals(contextSpy.calls.length >= 1, true)

      contextSpy.restore()
    })

    await t.step('should reject null default when not nullable', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        default: null
      }

      const contextSpy = spy(mockParseContext, 'logIssue')

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext as ParseContextType
      })

      assertEquals(oasString.default, nothing)
      assertEquals(contextSpy.calls.length >= 1, true)

      contextSpy.restore()
    })
  })

  await t.step('string properties', async t => {
    await t.step('should preserve all string metadata', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        title: 'User Name',
        description: 'The name of the user',
        format: 'email',
        minLength: 5,
        maxLength: 100,
        pattern: '^[a-z]+$'
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.title, new Present('User Name'))
      assertEquals(oasString.description, new Present('The name of the user'))
      assertEquals(oasString.format, new Present('email'))
      assertEquals(oasString.minLength, new Present(5))
      assertEquals(oasString.maxLength, new Present(100))
      assertEquals(oasString.pattern, new Present('^[a-z]+$'))
    })

    await t.step('should preserve readOnly, writeOnly, deprecated flags', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        readOnly: true,
        writeOnly: false,
        deprecated: true
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.readOnly, true)
      assertEquals(oasString.writeOnly, false)
      assertEquals(oasString.deprecated, true)
    })
  })

  await t.step('complex schemas', async t => {
    await t.step('should handle complete schema with all properties', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema: OpenAPIV3.SchemaObject = {
        type: 'string',
        title: 'Email',
        description: 'User email address',
        format: 'email',
        nullable: true,
        example: 'user@example.com',
        default: 'default@example.com',
        enum: ['user@example.com', 'admin@example.com', null],
        minLength: 5,
        maxLength: 255,
        pattern: '^[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}$',
        readOnly: false,
        writeOnly: false,
        deprecated: false
      }

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.title, new Present('Email'))
      assertEquals(oasString.description, new Present('User email address'))
      assertEquals(oasString.format, new Present('email'))
      assertEquals(oasString.nullable, true)
      assertEquals(oasString.example, new Present('user@example.com'))
      assertEquals(oasString.default, new Present('default@example.com'))
      assertEquals(oasString.enums, new Present(['user@example.com', 'admin@example.com', null]))
      assertEquals(oasString.minLength, new Present(5))
      assertEquals(oasString.maxLength, new Present(255))
      assertEquals(oasString.pattern, new Present('^[\\w.-]+@[\\w.-]+\\.[a-zA-Z]{2,}$'))
    })

    await t.step('should handle schema with extension fields (x-* properties)', () => {
      const stackTrail = new StackTrail(['TEST'])
      const schema = {
        type: 'string',
        description: 'With extensions',
        'x-custom-field': 'custom value',
        'x-internal-id': 123
      } as OpenAPIV3.SchemaObject

      const oasString = toString({
        value: schema,
        stackTrail,
        context: mockParseContext
      })

      assertEquals(oasString.description, new Present('With extensions'))
      assertExists(oasString.extensionFields)
      assertEquals(oasString.extensionFields?.['x-custom-field'], 'custom value')
      assertEquals(oasString.extensionFields?.['x-internal-id'], 123)
    })
  })
})

Deno.test('toParsedString', async t => {
  await t.step('format validation', async t => {
    await t.step('should accept valid string formats', () => {
      const stackTrail = new StackTrail(['TEST'])
      const validFormats = [
        'date-time',
        'time',
        'date',
        'duration',
        'email',
        'hostname',
        'ipv4',
        'ipv6',
        'uuid',
        'uri',
        'regex',
        'password',
        'byte',
        'binary',
        'uri-template'
      ] as const

      validFormats.forEach(format => {
        const oasString = toParsedString({
          context: mockParseContext,
          nullable: false,
          example: undefined,
          enums: undefined,
          defaultValue: undefined,
          stackTrail,
          value: {
            type: 'string',
            format
          }
        })

        assertEquals(oasString.format, new Present(format))
      })
    })

    await t.step('should preserve an unknown format without warning', () => {
      const stackTrail = new StackTrail(['TEST'])
      const contextSpy = spy(mockParseContext, 'logIssue')

      const oasString = toParsedString({
        context: mockParseContext as ParseContextType,
        nullable: false,
        example: undefined,
        enums: undefined,
        defaultValue: undefined,
        stackTrail,
        value: {
          type: 'string',
          format: 'custom-format'
        }
      })

      // `format` is an open vocabulary: a custom format is preserved as-is and
      // is NOT warned — it is spec-legal, not a deviation.
      assertEquals(oasString.format, new Present('custom-format'))
      assertEquals(contextSpy.calls.length, 0)

      contextSpy.restore()
    })
  })

  await t.step('property preservation', async t => {
    await t.step('should preserve all standard string properties', () => {
      const stackTrail = new StackTrail(['TEST'])
      const oasString = toParsedString({
        context: mockParseContext,
        nullable: true,
        example: 'example text',
        enums: ['a', 'b', 'c', null],
        defaultValue: 'a',
        stackTrail,
        value: {
          type: 'string',
          title: 'Title',
          description: 'Description',
          format: 'email',
          maxLength: 100,
          minLength: 1,
          pattern: '^[a-z]+$',
          readOnly: true,
          writeOnly: false,
          deprecated: true
        }
      })

      assertEquals(oasString.title, new Present('Title'))
      assertEquals(oasString.description, new Present('Description'))
      assertEquals(oasString.format, new Present('email'))
      assertEquals(oasString.maxLength, new Present(100))
      assertEquals(oasString.minLength, new Present(1))
      assertEquals(oasString.pattern, new Present('^[a-z]+$'))
      assertEquals(oasString.nullable, true)
      assertEquals(oasString.example, new Present('example text'))
      assertEquals(oasString.enums, new Present(['a', 'b', 'c', null]))
      assertEquals(oasString.default, new Present('a'))
      assertEquals(oasString.readOnly, true)
      assertEquals(oasString.writeOnly, false)
      assertEquals(oasString.deprecated, true)
    })

    await t.step('should handle minimal schema', () => {
      const stackTrail = new StackTrail(['TEST'])
      const oasString = toParsedString({
        context: mockParseContext,
        nullable: undefined,
        example: undefined,
        enums: undefined,
        defaultValue: undefined,
        stackTrail,
        value: {
          type: 'string'
        }
      })

      assertEquals(oasString.type, 'string')
      assertEquals(oasString.nullable, undefined)
      assertEquals(oasString.example, nothing)
      assertEquals(oasString.enums, nothing)
      assertEquals(oasString.default, nothing)
    })
  })

  await t.step('length constraints', async t => {
    await t.step('should handle minLength and maxLength', () => {
      const stackTrail = new StackTrail(['TEST'])
      const oasString = toParsedString({
        context: mockParseContext,
        nullable: false,
        example: undefined,
        enums: undefined,
        defaultValue: undefined,
        stackTrail,
        value: {
          type: 'string',
          minLength: 10,
          maxLength: 50
        }
      })

      assertEquals(oasString.minLength, new Present(10))
      assertEquals(oasString.maxLength, new Present(50))
    })

    await t.step('should handle zero minLength', () => {
      const stackTrail = new StackTrail(['TEST'])
      const oasString = toParsedString({
        context: mockParseContext,
        nullable: false,
        example: undefined,
        enums: undefined,
        defaultValue: undefined,
        stackTrail,
        value: {
          type: 'string',
          minLength: 0
        }
      })

      assertEquals(oasString.minLength, new Present(0))
    })
  })

  await t.step('pattern validation', async t => {
    await t.step('should preserve regex patterns', () => {
      const stackTrail = new StackTrail(['TEST'])
      const patterns = [
        '^[a-z]+$',
        '\\d{3}-\\d{2}-\\d{4}',
        '^[A-Z][a-z]*$',
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
      ]

      patterns.forEach(pattern => {
        const oasString = toParsedString({
          context: mockParseContext,
          nullable: false,
          example: undefined,
          enums: undefined,
          defaultValue: undefined,
          stackTrail,
          value: {
            type: 'string',
            pattern
          }
        })

        assertEquals(oasString.pattern, new Present(pattern))
      })
    })
  })

  await t.step('extension fields', async t => {
    await t.step('should preserve extension fields', () => {
      const stackTrail = new StackTrail(['TEST'])
      const oasString = toParsedString({
        context: mockParseContext,
        nullable: false,
        example: undefined,
        enums: undefined,
        defaultValue: undefined,
        stackTrail,
        value: {
          type: 'string',
          'x-custom': 'value',
          'x-internal-id': 123,
          'x-metadata': { key: 'value' }
        } as OpenAPIV3.SchemaObject
      })

      assertExists(oasString.extensionFields)
      assertEquals(oasString.extensionFields?.['x-custom'], 'value')
      assertEquals(oasString.extensionFields?.['x-internal-id'], 123)
      assertEquals(oasString.extensionFields?.['x-metadata'], { key: 'value' })
    })
  })
})
