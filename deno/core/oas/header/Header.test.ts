import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assertEquals, assertThrows } from '@std/assert'
import { OasHeader } from './Header.ts'
import { OasString } from '../string/String.ts'
import { OasNumber } from '../number/Number.ts'
import { OasMediaType } from '../mediaType/MediaType.ts'
import { OasExample } from '../example/Example.ts'
import { fillers } from '@/testing/mod.ts'

Deno.test('OasHeader', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const schema = new OasString({ ...fillers.OasString, minLength: new Present(1), maxLength: new Present(100) })
      const examples = {
        example1: new OasExample({ ...fillers.OasExample, value: new Present('Bearer token123'), summary: new Present('Auth token') })
      }
      const extensionFields = { 'x-custom': 'value' }

      const header = new OasHeader({
        description: new Present('Authorization header'),
        required: true,
        deprecated: false,
        schema: new Present(schema),
        examples,
        extensionFields
      })

      assertEquals(header.oasType, 'header')
      assertEquals(header.description, new Present('Authorization header'))
      assertEquals(header.required, true)
      assertEquals(header.deprecated, false)
      assertEquals(header.schema, new Present(schema))
      assertEquals(header.examples, examples)
      assertEquals(header.extensionFields, extensionFields)
      assertEquals(header.content, {})
    })

    await t.step('should initialize with minimal required properties', () => {
      const header = new OasHeader(fillers.OasHeader)

      assertEquals(header.oasType, 'header')
      assertEquals(header.description, nothing)
      assertEquals(header.required, false)
      assertEquals(header.deprecated, false)
      assertEquals(header.schema, nothing)
      assertEquals(header.examples, {})
      assertEquals(header.content, {})
      assertEquals(header.extensionFields, {})
    })

    await t.step('should handle optional properties correctly', () => {
      const header = new OasHeader({
        ...fillers.OasHeader,
        description: new Present('Test header'),
        required: false
      })

      assertEquals(header.description, new Present('Test header'))
      assertEquals(header.required, false)
      assertEquals(header.deprecated, false)
      assertEquals(header.schema, nothing)
    })

    await t.step('should set oasType to header', () => {
      const header = new OasHeader(fillers.OasHeader)
      assertEquals(header.oasType, 'header')
    })

    await t.step('should handle extension fields (x-* properties)', () => {
      const extensionFields = {
        'x-rate-limit': 100,
        'x-custom-field': 'custom value',
        'x-nested': { deep: { property: true } }
      }

      const header = new OasHeader({ ...fillers.OasHeader, extensionFields })

      assertEquals(header.extensionFields, extensionFields)
      assertEquals(header.extensionFields?.['x-rate-limit'], 100)
      assertEquals(header.extensionFields?.['x-custom-field'], 'custom value')
    })

    await t.step('should handle examples and content properties', () => {
      const examples = {
        minimal: new OasExample({ ...fillers.OasExample, value: new Present('10') }),
        full: new OasExample({
          ...fillers.OasExample,
          value: new Present('100'),
          summary: new Present('Maximum rate limit'),
          description: new Present('The maximum number of requests per hour')
        })
      }

      const content = {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasNumber({ ...fillers.OasNumber, minimum: new Present(1), maximum: new Present(1000) })))
        })
      }

      const header = new OasHeader({ ...fillers.OasHeader, examples, content })

      assertEquals(header.examples, examples)
      assertEquals(header.content, content)
    })
  })

  await t.step('isRef() method', async t => {
    await t.step('should return false for OasHeader instance (not a reference)', () => {
      const header = new OasHeader({
        description: new Present('Test header'),
        schema: new Present(new OasString(fillers.OasString))
      })

      assertEquals(header.isRef(), false)
    })

    await t.step('should work correctly with type narrowing', () => {
      const header = new OasHeader({ ...fillers.OasHeader, description: new Present('Test') })

      if (!header.isRef()) {
        // Type should be OasHeader here, not OasRef<'header'>
        assertEquals(header.oasType, 'header')
        assertEquals(header.description, new Present('Test'))
      }
    })

    await t.step('should always return false regardless of properties', () => {
      const headers = [
        new OasHeader(fillers.OasHeader),
        new OasHeader({ ...fillers.OasHeader, description: new Present('Test') }),
        new OasHeader({ ...fillers.OasHeader, schema: new Present(new OasString(fillers.OasString)), required: true }),
        new OasHeader({ ...fillers.OasHeader, deprecated: true, extensionFields: { 'x-test': 1 } })
      ]

      headers.forEach(header => {
        assertEquals(header.isRef(), false)
      })
    })
  })

  await t.step('resolve() method', async t => {
    await t.step('should return self when called on OasHeader instance', () => {
      const header = new OasHeader({
        description: new Present('Authorization header'),
        required: true,
        schema: new Present(new OasString(fillers.OasString))
      })

      const resolved = header.resolve()

      assertEquals(resolved, header)
      assertEquals(resolved.description, new Present('Authorization header'))
      assertEquals(resolved.required, true)
    })

    await t.step('should not throw errors', () => {
      const header = new OasHeader(fillers.OasHeader)
      const resolved = header.resolve()
      assertEquals(resolved, header)
    })

    await t.step('should maintain all properties after resolve', () => {
      const schema = new OasString({ ...fillers.OasString, pattern: new Present('^[A-Z]+$') })
      const examples = { test: new OasExample({ ...fillers.OasExample, value: new Present('ABC') }) }

      const header = new OasHeader({
        description: new Present('Pattern header'),
        required: false,
        deprecated: true,
        schema: new Present(schema),
        examples,
        extensionFields: { 'x-custom': 'value' }
      })

      const resolved = header.resolve()

      assertEquals(resolved.description, new Present('Pattern header'))
      assertEquals(resolved.required, false)
      assertEquals(resolved.deprecated, true)
      assertEquals(resolved.schema, new Present(schema))
      assertEquals(resolved.examples, examples)
      assertEquals(resolved.extensionFields, { 'x-custom': 'value' })
    })
  })

  await t.step('resolveOnce() method', async t => {
    await t.step('should return self when called on OasHeader instance', () => {
      const header = new OasHeader({
        description: new Present('Test header'),
        schema: new Present(new OasNumber(fillers.OasNumber))
      })

      const resolved = header.resolveOnce()

      assertEquals(resolved, header)
      assertEquals(resolved.description, new Present('Test header'))
    })

    await t.step('should behave identically to resolve() for non-reference headers', () => {
      const header = new OasHeader({
        ...fillers.OasHeader,
        description: new Present('Compare methods'),
        required: true,
        deprecated: false
      })

      const resolved = header.resolve()
      const resolvedOnce = header.resolveOnce()

      assertEquals(resolved, resolvedOnce)
      assertEquals(resolved, header)
    })

    await t.step('should maintain all properties after resolveOnce', () => {
      const content = {
        'text/plain': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'text/plain',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }

      const header = new OasHeader({
        ...fillers.OasHeader,
        description: new Present('Content header'),
        content,
        extensionFields: { 'x-test': 123 }
      })

      const resolved = header.resolveOnce()

      assertEquals(resolved.description, new Present('Content header'))
      assertEquals(resolved.content, content)
      assertEquals(resolved.extensionFields, { 'x-test': 123 })
    })
  })

  await t.step('toSchema() method', async t => {
    await t.step('should return schema when schema property is defined', () => {
      const schema = new OasString({ ...fillers.OasString, minLength: new Present(5) })
      const header = new OasHeader({ ...fillers.OasHeader, schema: new Present(schema) })

      const result = header.toSchema()

      assertEquals(result, schema)
    })

    await t.step('should throw error when neither schema nor content exists', () => {
      const header = new OasHeader({ ...fillers.OasHeader, description: new Present('No schema') })

      assertThrows(() => header.toSchema(), Error, 'Header has neither schema nor content')
    })

    await t.step(
      'should extract schema from content with default media type (application/json)',
      () => {
        const jsonSchema = new OasNumber({ ...fillers.OasNumber, minimum: new Present(0) })
        const header = new OasHeader({
          ...fillers.OasHeader,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(jsonSchema))
            })
          }
        })

        const result = header.toSchema()

        assertEquals(result?.resolve(), jsonSchema)
      }
    )

    await t.step('should extract schema from content with custom media type', () => {
      const xmlSchema = new OasString({ ...fillers.OasString, pattern: new Present('<.*>') })
      const header = new OasHeader({
        ...fillers.OasHeader,
        content: {
          'application/xml': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/xml',
            schema: new Present(toSchemaRef(xmlSchema))
          })
        }
      })

      const result = header.toSchema('application/xml')

      assertEquals(result?.resolve(), xmlSchema)
    })

    await t.step('should handle content with multiple media types', () => {
      const jsonSchema = new OasNumber(fillers.OasNumber)
      const xmlSchema = new OasString(fillers.OasString)
      const textSchema = new OasString({ ...fillers.OasString, maxLength: new Present(100) })

      const header = new OasHeader({
        ...fillers.OasHeader,
        content: {
          'application/json': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/json',
            schema: new Present(toSchemaRef(jsonSchema))
          }),
          'application/xml': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/xml',
            schema: new Present(toSchemaRef(xmlSchema))
          }),
          'text/plain': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'text/plain',
            schema: new Present(toSchemaRef(textSchema))
          })
        }
      })

      assertEquals(header.toSchema('application/json')?.resolve(), jsonSchema)
      assertEquals(header.toSchema('application/xml')?.resolve(), xmlSchema)
      assertEquals(header.toSchema('text/plain')?.resolve(), textSchema)
    })

    await t.step('should prioritize schema property over content', () => {
      const directSchema = new OasString({ ...fillers.OasString, minLength: new Present(10) })
      const contentSchema = new OasString({ ...fillers.OasString, minLength: new Present(5) })

      const header = new OasHeader({
        ...fillers.OasHeader,
        schema: new Present(directSchema),
        content: {
          'application/json': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/json',
            schema: new Present(toSchemaRef(contentSchema))
          })
        }
      })

      const result = header.toSchema()

      assertEquals(result, directSchema)
      assertEquals(result, directSchema) // Verify it's the direct schema, not content schema
    })

    await t.step('reads the only content entry whatever the media type', () => {
      // Header `content` has exactly one entry, so it is read for any media
      // type, as `OasParameter.toSchema` does.
      const xmlSchema = new OasString(fillers.OasString)
      const header = new OasHeader({
        ...fillers.OasHeader,
        content: {
          'application/xml': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/xml',
            schema: new Present(toSchemaRef(xmlSchema))
          })
        }
      })

      assertEquals(header.toSchema()?.resolve(), xmlSchema)
      assertEquals(header.toSchema('application/json')?.resolve(), xmlSchema)
    })

    await t.step('should throw error when content exists but has no schema', () => {
      const header = new OasHeader({
        ...fillers.OasHeader,
        content: {
          'application/json': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/json'
            // No schema provided
          })
        }
      })

      assertThrows(
        () => header.toSchema('application/json'),
        Error,
        'Schema not found for media type "application/json"'
      )
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step('should convert header to OpenAPI v3 JSON format', () => {
      const schema = new OasString(fillers.OasString)
      const header = new OasHeader({
        description: new Present('Test header'),
        required: true,
        deprecated: false,
        schema: new Present(schema)
      })

      const result = toJsonSchema(header, { resolve: false })

      assertEquals(result.description, 'Test header')
      assertEquals(result.required, true)
      assertEquals(result.deprecated, false)
      assertEquals(typeof result.schema, 'object')
    })

    await t.step('should include all standard properties', () => {
      const header = new OasHeader({
        description: new Present('Authorization token'),
        required: true,
        deprecated: true,
        schema: new Present(new OasString({ ...fillers.OasString, pattern: new Present('^Bearer .+$') }))
      })

      const result = toJsonSchema(header, { resolve: false })

      assertEquals(result.description, 'Authorization token')
      assertEquals(result.required, true)
      assertEquals(result.deprecated, true)
      assertEquals(result.schema !== undefined, true)
    })

    await t.step('should include schema when present', () => {
      const schema = new OasNumber({ ...fillers.OasNumber, minimum: new Present(0), maximum: new Present(100) })
      const header = new OasHeader({ ...fillers.OasHeader, schema: new Present(schema) })

      const result = toJsonSchema(header, { resolve: false })

      assertEquals(result.schema !== undefined, true)
      // Schema object exists (checking structure without accessing type directly due to union type)
      assertEquals(typeof result.schema, 'object')
    })

    await t.step('should include examples when present', () => {
      const examples = {
        low: new OasExample({ ...fillers.OasExample, value: new Present(10), summary: new Present('Low limit') }),
        high: new OasExample({ ...fillers.OasExample, value: new Present(1000), summary: new Present('High limit') })
      }

      const header = new OasHeader({
        ...fillers.OasHeader,
        schema: new Present(new OasNumber(fillers.OasNumber)),
        examples
      })

      const result = toJsonSchema(header, { resolve: false })

      // Each example is written out as JSON, not as the class instance.
      assertEquals(result.examples, {
        low: toJsonSchema(examples.low, { resolve: false }),
        high: toJsonSchema(examples.high, { resolve: false })
      })
    })

    await t.step('should default required and deprecated to false when undefined', () => {
      const header = new OasHeader({
        description: new Present('Optional header'),
        schema: new Present(new OasString(fillers.OasString))
      })

      const result = toJsonSchema(header, { resolve: false })

      assertEquals(result.required, false)
      assertEquals(result.deprecated, false)
    })

    await t.step('should handle header with no schema', () => {
      const header = new OasHeader({
        ...fillers.OasHeader,
        description: new Present('Header without schema'),
        required: false
      })

      const result = toJsonSchema(header, { resolve: false })

      assertEquals(result.description, 'Header without schema')
      assertEquals(result.required, false)
      assertEquals(result.deprecated, false)
      assertEquals(result.schema, undefined)
    })
  })

  await t.step('property handling', async t => {
    await t.step('should handle required flag correctly', () => {
      const requiredHeader = new OasHeader({ ...fillers.OasHeader, required: true })
      const optionalHeader = new OasHeader({ ...fillers.OasHeader, required: false })
      const defaultHeader = new OasHeader(fillers.OasHeader)

      assertEquals(requiredHeader.required, true)
      assertEquals(optionalHeader.required, false)
      assertEquals(defaultHeader.required, false)
    })

    await t.step('should handle deprecated flag correctly', () => {
      const deprecatedHeader = new OasHeader({ ...fillers.OasHeader, deprecated: true })
      const activeHeader = new OasHeader({ ...fillers.OasHeader, deprecated: false })
      const defaultHeader = new OasHeader(fillers.OasHeader)

      assertEquals(deprecatedHeader.deprecated, true)
      assertEquals(activeHeader.deprecated, false)
      assertEquals(defaultHeader.deprecated, false)
    })

    await t.step('should handle description field', () => {
      const header1 = new OasHeader({ ...fillers.OasHeader, description: new Present('Short description') })
      const header2 = new OasHeader({
        ...fillers.OasHeader,
        description: new Present('A very long description that explains the header in detail')
      })
      const header3 = new OasHeader(fillers.OasHeader)

      assertEquals(header1.description, new Present('Short description'))
      assertEquals(
        header2.description,
        new Present('A very long description that explains the header in detail')
      )
      assertEquals(header3.description, nothing)
    })

    await t.step('should handle complex schema objects', () => {
      const stringSchema = new OasString({
        ...fillers.OasString,
        minLength: new Present(1),
        maxLength: new Present(255),
        pattern: new Present('^[a-zA-Z0-9-]+$')
      })

      const numberSchema = new OasNumber({
        ...fillers.OasNumber,
        minimum: new Present(0),
        maximum: new Present(1000),
        multipleOf: new Present(10)
      })

      const header1 = new OasHeader({ ...fillers.OasHeader, schema: new Present(stringSchema) })
      const header2 = new OasHeader({ ...fillers.OasHeader, schema: new Present(numberSchema) })

      assertEquals(header1.schema, new Present(stringSchema))
      assertEquals(header2.schema, new Present(numberSchema))
    })

    await t.step('should handle multiple examples', () => {
      const examples = {
        minimal: new OasExample({
          ...fillers.OasExample,
          value: new Present('Bearer abc123'),
          summary: new Present('Minimal token')
        }),
        standard: new OasExample({
          ...fillers.OasExample,
          value: new Present('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0'),
          summary: new Present('Standard JWT token'),
          description: new Present('A typical JWT bearer token')
        }),
        withExternal: new OasExample({
          ...fillers.OasExample,
          value: new Present('Bearer token'),
          externalValue: new Present('https://example.com/token.txt')
        })
      }

      const header = new OasHeader({ ...fillers.OasHeader, examples })

      assertEquals(header.examples, examples)
      assertEquals(Object.keys(header.examples ?? {}).length, 3)
    })
  })

  await t.step('edge cases and integration', async t => {
    await t.step('should handle empty header object', () => {
      const header = new OasHeader(fillers.OasHeader)

      assertEquals(header.oasType, 'header')
      assertEquals(header.description, nothing)
      assertEquals(header.required, false)
      assertEquals(header.deprecated, false)
      assertEquals(header.schema, nothing)
      assertEquals(header.examples, {})
      assertEquals(header.content, {})
      assertEquals(header.extensionFields, {})
    })

    await t.step('should handle header with only extension fields', () => {
      const header = new OasHeader({
        ...fillers.OasHeader,
        extensionFields: {
          'x-custom-1': 'value1',
          'x-custom-2': { nested: true }
        }
      })

      assertEquals(header.extensionFields?.['x-custom-1'], 'value1')
      assertEquals(header.extensionFields?.['x-custom-2'], { nested: true })
      assertEquals(header.schema, nothing)
      assertEquals(header.description, nothing)
    })

    await t.step('should work with common header scenarios', () => {
      // Authorization header
      const authHeader = new OasHeader({
        description: new Present('Bearer token for API authentication'),
        required: true,
        schema: new Present(new OasString({ ...fillers.OasString, pattern: new Present('^Bearer [A-Za-z0-9-._~+/]+=*$') }))
      })

      // Rate limit header
      const rateLimitHeader = new OasHeader({
        description: new Present('Number of requests remaining'),
        required: false,
        schema: new Present(new OasNumber({ ...fillers.OasNumber, minimum: new Present(0) })),
        examples: {
          normal: new OasExample({ ...fillers.OasExample, value: new Present(95) }),
          limited: new OasExample({ ...fillers.OasExample, value: new Present(5) })
        }
      })

      // Content-Type header
      const contentTypeHeader = new OasHeader({
        description: new Present('Media type of the response'),
        required: true,
        schema: new Present(new OasString({ ...fillers.OasString, pattern: new Present('^[a-z]+/[a-z0-9.+-]+$') })),
        examples: {
          json: new OasExample({ ...fillers.OasExample, value: new Present('application/json') }),
          xml: new OasExample({ ...fillers.OasExample, value: new Present('application/xml') })
        }
      })

      assertEquals(authHeader.required, true)
      assertEquals(rateLimitHeader.required, false)
      assertEquals(contentTypeHeader.examples !== undefined, true)
    })

    await t.step('should handle headers with both schema and content (unusual edge case)', () => {
      const directSchema = new OasString(fillers.OasString)
      const contentSchema = new OasNumber(fillers.OasNumber)

      const header = new OasHeader({
        ...fillers.OasHeader,
        schema: new Present(directSchema),
        content: {
          'application/json': new OasMediaType({
            ...fillers.OasMediaType,
            mediaType: 'application/json',
            schema: new Present(toSchemaRef(contentSchema))
          })
        }
      })

      // Schema should take priority
      assertEquals(header.toSchema(), directSchema)
      assertEquals(header.schema, new Present(directSchema))
      assertEquals(header.content !== undefined, true)
    })
  })
})
