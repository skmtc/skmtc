import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertExists } from '@std/assert'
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
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'
import { fillers } from '@/testing/mod.ts'

// Helper to create basic ToJsonSchemaOptions
const createMockOptions = (): ToJsonSchemaOptions => ({
  resolve: false
})

Deno.test('OasResponse - Constructor', async t => {
  await t.step('should create response with all fields', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Success response'),
      headers: {
        'X-Custom-Header': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Custom header'),
          schema: new Present(new OasString(fillers.OasString))
        })
      },
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      extensionFields: {
        'x-custom': 'value'
      }
    })

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, new Present('Success response'))
    assertExists(response.headers)
    assertExists(response.content)
    assertEquals(response.extensionFields, { 'x-custom': 'value' })
  })

  await t.step('should create response with minimal fields', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Minimal response')
    })

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, new Present('Minimal response'))
    assertEquals(response.headers, {})
    assertEquals(response.content, {})
    assertEquals(response.extensionFields, {})
  })

  await t.step('should create response with undefined description', () => {
    const response = new OasResponse(fillers.OasResponse)

    assertEquals(response.oasType, 'response')
    assertEquals(response.description, nothing)
  })

  await t.step('should create response with empty objects', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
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
    const response = new OasResponse({ ...fillers.OasResponse, description: new Present('Test') })
    assertEquals(response.isRef(), false)
  })

  await t.step('resolve() should return self', () => {
    const response = new OasResponse({ ...fillers.OasResponse, description: new Present('Test') })
    assertEquals(response.resolve(), response)
  })

  await t.step('resolveOnce() should return self', () => {
    const response = new OasResponse({ ...fillers.OasResponse, description: new Present('Test') })
    assertEquals(response.resolveOnce(), response)
  })
})

Deno.test('OasResponse - toSchema()', async t => {
  await t.step('should extract schema for default application/json media type', () => {
    // The schema of a body or a response is a ref: the parser makes it a component.
    const { ref } = toSchemaRefs(() => ({
      Text: new OasString({ ...fillers.OasString, description: new Present('Test schema') })
    }))
    const schema = ref('Text')
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(schema)
        })
      }
    })

    const extractedSchema = response.toSchema()
    assertEquals(extractedSchema, new Present(schema))
  })

  await t.step('should extract schema for custom media type', () => {
    const { ref } = toSchemaRefs(() => ({
      Json: new OasString({ ...fillers.OasString, description: new Present('JSON schema') }),
      Xml: new OasString({ ...fillers.OasString, description: new Present('XML schema') })
    }))
    const jsonSchema = ref('Json')
    const xmlSchema = ref('Xml')
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(jsonSchema)
        }),
        'application/xml': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/xml',
          schema: new Present(xmlSchema)
        })
      }
    })

    assertEquals(response.toSchema('application/json'), new Present(jsonSchema))
    assertEquals(response.toSchema('application/xml'), new Present(xmlSchema))
  })

  await t.step('should return nothing for missing content', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('No content')
    })

    assertEquals(response.toSchema(), nothing)
  })

  await t.step('should return nothing for missing media type', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    assertEquals(response.toSchema('application/xml'), nothing)
  })

  await t.step('should handle OasRef as schema', () => {
    const document = toOasParsedDocument(
      new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: []
      })
    )
    const schemaRef = new OasRef(
      { $ref: '#/components/schemas/User', refType: 'schema' },
      toRefParseContextStub(document)
    )
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(schemaRef)
        })
      }
    })

    const extractedSchema = response.toSchema()
    assertEquals(extractedSchema, new Present(schemaRef))
  })

  await t.step('should return nothing when content exists but media type has no schema', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json'
        })
      }
    })

    assertEquals(response.toSchema(), nothing)
  })
})

Deno.test('OasResponse - toJsonSchema()', async t => {
  const options = createMockOptions()

  await t.step('should convert response with all fields to JSON', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Success response'),
      headers: {
        'X-Total-Count': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Total count'),
          schema: new Present(new OasInteger(fillers.OasInteger))
        })
      },
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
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
      ...fillers.OasResponse,
      description: new Present('Minimal response')
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'Minimal response')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
    assertEquals(jsonSchema.summary, undefined)
  })

  await t.step('should emit the 3.2 summary when set', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      summary: new Present('A page of pets'),
      description: new Present('ok')
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.summary, 'A page of pets')
    assertEquals(jsonSchema.description, 'ok')
  })

  await t.step('should use empty string for undefined description', () => {
    const response = new OasResponse(fillers.OasResponse)

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, '')
  })

  await t.step('should convert headers properly', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      headers: {
        'X-Custom-1': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Header 1'),
          schema: new Present(new OasString(fillers.OasString))
        }),
        'X-Custom-2': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Header 2'),
          schema: new Present(new OasInteger(fillers.OasInteger))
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
      ...fillers.OasResponse,
      description: new Present('Test'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        }),
        'application/xml': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/xml',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        }),
        'text/plain': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'text/plain',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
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
      ...fillers.OasResponse,
      description: new Present('No headers or content')
    })

    const jsonSchema = toJsonSchema(response, options)

    assertEquals(jsonSchema.description, 'No headers or content')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
  })

  await t.step('should handle empty headers and content objects', () => {
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Empty objects'),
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
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: []
      })
    )
    const headerRef = new OasRef(
      { $ref: '#/components/headers/X-Rate-Limit', refType: 'header' },
      toRefParseContextStub(document)
    )

    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Test'),
      headers: {
        'X-Rate-Limit': headerRef,
        'X-Custom': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Custom header'),
          schema: new Present(new OasString(fillers.OasString))
        })
      }
    })

    const jsonSchema = toJsonSchema(response, options)
    assertExists(jsonSchema.headers)
    assertExists(jsonSchema.headers?.['X-Rate-Limit'])
    assertExists(jsonSchema.headers?.['X-Custom'])
  })

  await t.step('should handle response with multiple content types and headers', () => {
    const { ref } = toSchemaRefs(() => ({
      Item: new OasObject({ ...fillers.OasObject, properties: { id: new OasString(fillers.OasString), name: new OasString(fillers.OasString) } })
    }))
    const response = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Multi-format response'),
      headers: {
        'Content-Type': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Content type'),
          schema: new Present(new OasString(fillers.OasString))
        }),
        'X-Total-Count': new OasHeader({
          ...fillers.OasHeader,
          description: new Present('Total items'),
          schema: new Present(new OasInteger({ ...fillers.OasInteger, minimum: new Present(0) }))
        })
      },
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(ref('Item'))
        }),
        'application/xml': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/xml',
          schema: new Present(ref('Item'))
        })
      }
    })

    assertEquals(response.description, new Present('Multi-format response'))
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
      ...fillers.OasResponse,
      description: new Present('Extended response'),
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
      ...fillers.OasResponse,
      description: new Present('No content returned')
    })

    assertEquals(response.description, new Present('No content returned'))
    assertEquals(response.headers, {})
    assertEquals(response.content, {})
    assertEquals(response.toSchema(), nothing)

    const jsonSchema = toJsonSchema(response, options)
    assertEquals(jsonSchema.description, 'No content returned')
    assertEquals(jsonSchema.headers, undefined)
    assertEquals(jsonSchema.content, undefined)
  })

  await t.step('should handle error response with detailed schema', () => {
    const { ref, schemas } = toSchemaRefs(() => ({
      ValidationError: new OasObject({
        ...fillers.OasObject,
        properties: {
          error: new OasString({ ...fillers.OasString, description: new Present('Error message') }),
          code: new OasString({ ...fillers.OasString, description: new Present('Error code') })
        },
        required: ['error', 'code']
      })
    }))
    const errorResponse = new OasResponse({
      ...fillers.OasResponse,
      description: new Present('Validation error'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(ref('ValidationError'))
        })
      }
    })

    const schema = errorResponse.toSchema()
    assert(Present.is(schema))
    assertEquals(schema.inner.oasType, 'ref')
    assertEquals(schema.inner.resolve(), schemas.ValidationError)
  })

  await t.step('should maintain oasType property', () => {
    const response = new OasResponse({ ...fillers.OasResponse, description: new Present('Test') })
    assertEquals(response.oasType, 'response')

    // Verify oasType is not changed by methods
    response.resolve()
    assertEquals(response.oasType, 'response')

    response.resolveOnce()
    assertEquals(response.oasType, 'response')
  })
})
