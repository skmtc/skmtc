import { toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'
import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertExists } from '@std/assert'
import { OasResponse } from './Response.ts'
import { OasHeader } from '../header/Header.ts'
import { OasMediaType } from '../mediaType/MediaType.ts'
import { OasRef } from '../ref/Ref.ts'
import { OasString } from '../string/String.ts'
import { OasInteger } from '../integer/Integer.ts'
import { OasObject } from '../object/Object.ts'
import { OasDocument } from '../document/Document.ts'
import { OasInfo } from '../info/Info.ts'
import { toOasParsedDocument } from '@/types/SkmtcDocument.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'

// Helper to create basic ToJsonSchemaOptions
const createMockOptions = (): ToJsonSchemaOptions => ({
  resolve: false
})

Deno.test('OasResponse - Constructor', async t => {
  await t.step('should create response with all fields', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Success response',
      headers: {
        'X-Custom-Header': new OasHeader({
          description: 'Custom header',
          schema: new OasString(OasString.leftOut)
        })
      },
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasString(OasString.leftOut)
        })
      },
      extensionFields: {
        'x-custom': 'value'
      }
    })

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, 'Success response')
    assertExists(response.headers)
    assertExists(response.content)
    assertEquals(response.extensionFields, { 'x-custom': 'value' })
  })

  await t.step('should create response with minimal fields', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Minimal response'
    })

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, 'Minimal response')
    assertEquals(response.headers, {})
    assertEquals(response.content, {})
    assertEquals(response.extensionFields, {})
  })

  await t.step('should create response with undefined description', () => {
    const response = new OasResponse(OasResponse.leftOut)

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, nothing)
  })

  await t.step('should create response with empty objects', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      headers: {},
      content: {},
      extensionFields: {}
    })

    assertEquals(response.headers, {})
    assertEquals(response.content, {})
    assertEquals(response.extensionFields, {})
  })
})

Deno.test('OasResponse - Type Methods', async t => {
  await t.step('isRef() should always return false', () => {
    const response = new OasResponse({ ...OasResponse.leftOut, description: 'Test' })
    assertEquals(response.isRef(), false)
  })

  await t.step('resolve() should return self', () => {
    const response = new OasResponse({ ...OasResponse.leftOut, description: 'Test' })
    assertEquals(response.resolve(), response)
  })

  await t.step('resolveOnce() should return self', () => {
    const response = new OasResponse({ ...OasResponse.leftOut, description: 'Test' })
    assertEquals(response.resolveOnce(), response)
  })
})

Deno.test('OasResponse - toSchema()', async t => {
  await t.step('should extract schema for default application/json media type', () => {
    const schema = new OasString({ ...OasString.leftOut, description: 'Test schema' })
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema
        })
      }
    })

    const extractedSchema = response.toSchema()
    assertEquals(extractedSchema, schema)
  })

  await t.step('should extract schema for custom media type', () => {
    const jsonSchema = new OasString({ ...OasString.leftOut, description: 'JSON schema' })
    const xmlSchema = new OasObject({ ...OasObject.leftOut, description: 'XML schema' })
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: jsonSchema
        }),
        'application/xml': new OasMediaType({
          mediaType: 'application/xml',
          schema: xmlSchema
        })
      }
    })

    assertEquals(response.toSchema('application/json'), jsonSchema)
    assertEquals(response.toSchema('application/xml'), xmlSchema)
  })

  await t.step('should return undefined for missing content', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'No content'
    })

    assertEquals(response.toSchema(), undefined)
  })

  await t.step('should return undefined for missing media type', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasString(OasString.leftOut)
        })
      }
    })

    assertEquals(response.toSchema('application/xml'), undefined)
  })

  await t.step('should handle OasRef as schema', () => {
    const document = toOasParsedDocument(
      new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...OasInfo.leftOut, title: 'Test', version: '1.0.0' }),
        operations: []
      })
    )
    const schemaRef = new OasRef(
      { $ref: '#/components/schemas/User', refType: 'schema' },
      toRefParseContextStub(document)
    )
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: schemaRef
        })
      }
    })

    const extractedSchema = response.toSchema()
    assertEquals(extractedSchema, schemaRef)
  })

  await t.step('should return undefined when content exists but media type has no schema', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json'
        })
      }
    })

    assertEquals(response.toSchema(), undefined)
  })
})

Deno.test('OasResponse - toJsonSchema()', async t => {
  const options = createMockOptions()

  await t.step('should convert response with all fields to JSON', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Success response',
      headers: {
        'X-Total-Count': new OasHeader({
          description: 'Total count',
          schema: new OasInteger(OasInteger.leftOut)
        })
      },
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasString(OasString.leftOut)
        })
      }
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'Success response')
    assertExists(jsonSchema.headers)
    assertExists(jsonSchema.content)
  })

  await t.step('should convert response with minimal fields', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Minimal response'
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'Minimal response')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
    assertEquals(jsonSchema.summary, undefined)
  })

  await t.step('should emit the 3.2 summary when set', () => {
    const response = new OasResponse({
      summary: 'A page of pets',
      description: 'ok'
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.summary, 'A page of pets')
    assertEquals(jsonSchema.description, 'ok')
  })

  await t.step('should use empty string for undefined description', () => {
    const response = new OasResponse(OasResponse.leftOut)

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, '')
  })

  await t.step('should convert headers properly', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      headers: {
        'X-Custom-1': new OasHeader({
          description: 'Header 1',
          schema: new OasString(OasString.leftOut)
        }),
        'X-Custom-2': new OasHeader({
          description: 'Header 2',
          schema: new OasInteger(OasInteger.leftOut)
        })
      }
    })

    const jsonSchema = toJsonSchema(response, options)

    assertExists(jsonSchema.headers)
    assertExists(jsonSchema.headers?.['X-Custom-1'])
    assertExists(jsonSchema.headers?.['X-Custom-2'])
  })

  await t.step('should convert multiple content types properly', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasString(OasString.leftOut)
        }),
        'application/xml': new OasMediaType({
          mediaType: 'application/xml',
          schema: new OasString(OasString.leftOut)
        }),
        'text/plain': new OasMediaType({
          mediaType: 'text/plain',
          schema: new OasString(OasString.leftOut)
        })
      }
    })

    const jsonSchema = toJsonSchema(response, options)

    assertExists(jsonSchema.content)
    assertExists(jsonSchema.content?.['application/json'])
    assertExists(jsonSchema.content?.['application/xml'])
    assertExists(jsonSchema.content?.['text/plain'])
  })

  await t.step('should handle undefined headers and content', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'No headers or content'
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'No headers or content')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
  })

  await t.step('should handle empty headers and content objects', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Empty objects',
      headers: {},
      content: {}
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'Empty objects')
    // toJsonSchema leaves an empty collection out.
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
  })
})

Deno.test('OasResponse - Integration Tests', async t => {
  const options = createMockOptions()

  await t.step('should handle response with headers containing OasRef', () => {
    const document = toOasParsedDocument(
      new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...OasInfo.leftOut, title: 'Test', version: '1.0.0' }),
        operations: []
      })
    )
    const headerRef = new OasRef(
      { $ref: '#/components/headers/X-Rate-Limit', refType: 'header' },
      toRefParseContextStub(document)
    )

    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Test',
      headers: {
        'X-Rate-Limit': headerRef,
        'X-Custom': new OasHeader({
          description: 'Custom header',
          schema: new OasString(OasString.leftOut)
        })
      }
    })

    const jsonSchema = toJsonSchema(response, options)
    assertExists(jsonSchema.headers)
    assertExists(jsonSchema.headers?.['X-Rate-Limit'])
    assertExists(jsonSchema.headers?.['X-Custom'])
  })

  await t.step('should handle response with multiple content types and headers', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Multi-format response',
      headers: {
        'Content-Type': new OasHeader({
          description: 'Content type',
          schema: new OasString(OasString.leftOut)
        }),
        'X-Total-Count': new OasHeader({
          description: 'Total items',
          schema: new OasInteger({ ...OasInteger.leftOut, minimum: 0 })
        })
      },
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasObject({
            ...OasObject.leftOut,
            properties: {
              id: new OasString(OasString.leftOut),
              name: new OasString(OasString.leftOut)
            }
          })
        }),
        'application/xml': new OasMediaType({
          mediaType: 'application/xml',
          schema: new OasObject({
            ...OasObject.leftOut,
            properties: {
              id: new OasString(OasString.leftOut),
              name: new OasString(OasString.leftOut)
            }
          })
        })
      }
    })

    assertEquals(response.description, 'Multi-format response')
    assertExists(response.headers)
    assertExists(response.content)

    const jsonSchema = toJsonSchema(response, options)
    assertExists(jsonSchema.headers)
    assertExists(jsonSchema.content)
    assertEquals(Object.keys(jsonSchema.headers!).length, 2)
    assertEquals(Object.keys(jsonSchema.content!).length, 2)
  })

  await t.step('should handle response with extension fields', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Extended response',
      extensionFields: {
        'x-custom-property': 'custom value',
        'x-metadata': {
          version: '1.0',
          deprecated: false
        }
      }
    })

    assertEquals(response.extensionFields?.['x-custom-property'], 'custom value')
    assertExists(response.extensionFields?.['x-metadata'])
  })

  await t.step('should handle no-content response (204 scenario)', () => {
    const response = new OasResponse({
      ...OasResponse.leftOut,
      description: 'No content returned'
    })

    assertEquals(response.description, 'No content returned')
    assertEquals(response.headers, {})
    assertEquals(response.content, {})
    assertEquals(response.toSchema(), undefined)

    const jsonSchema = toJsonSchema(response, options)
    assertEquals(jsonSchema.description, 'No content returned')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
  })

  await t.step('should handle error response with detailed schema', () => {
    const errorResponse = new OasResponse({
      ...OasResponse.leftOut,
      description: 'Validation error',
      content: {
        'application/json': new OasMediaType({
          mediaType: 'application/json',
          schema: new OasObject({
            ...OasObject.leftOut,
            properties: {
              error: new OasString({ ...OasString.leftOut, description: 'Error message' }),
              code: new OasString({ ...OasString.leftOut, description: 'Error code' })
            },
            required: ['error', 'code']
          })
        })
      }
    })

    const schema = errorResponse.toSchema()
    assertExists(schema)
    assertEquals(schema.oasType, 'schema')
  })

  await t.step('should maintain oasType property', () => {
    const response = new OasResponse({ ...OasResponse.leftOut, description: 'Test' })
    assertEquals(response.oasType, 'response')

    // Verify oasType is not changed by methods
    response.resolve()
    assertEquals(response.oasType, 'response')

    response.resolveOnce()
    assertEquals(response.oasType, 'response')
  })
})
