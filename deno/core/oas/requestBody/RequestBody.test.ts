import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertExists } from '@std/assert'
import { OasRequestBody } from './RequestBody.ts'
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

Deno.test('OasRequestBody - Constructor', async t => {
  await t.step('should create request body with required content field', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    assertEquals(requestBody.oasType, 'requestBody')
    assertExists(requestBody.content)
    assertEquals(requestBody.description, nothing)
    assertEquals(requestBody.required, false)
    assertEquals(requestBody.extensionFields, {})
  })

  await t.step('should create request body with all fields', () => {
    const { ref } = toSchemaRefs(() => ({ User: new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString) } }) }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('User creation request'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(ref('User'))
        })
      },
      required: true,
      extensionFields: {
        'x-custom': 'value'
      }
    })

    assertEquals(requestBody.oasType, 'requestBody')
    assertEquals(requestBody.description, new Present('User creation request'))
    assertExists(requestBody.content)
    assertEquals(requestBody.required, true)
    assertEquals(requestBody.extensionFields, { 'x-custom': 'value' })
  })

  await t.step('should create request body with multiple content types', () => {
    const { ref } = toSchemaRefs(() => ({ Form: new OasObject({ ...fillers.OasObject, properties: { field: new OasString(fillers.OasString) } }) }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Multi-format request'),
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
        'application/x-www-form-urlencoded': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/x-www-form-urlencoded',
          schema: new Present(ref('Form'))
        })
      },
      required: true
    })

    assertEquals(Object.keys(requestBody.content).length, 3)
    assertExists(requestBody.content['application/json'])
    assertExists(requestBody.content['application/xml'])
    assertExists(requestBody.content['application/x-www-form-urlencoded'])
  })

  await t.step('should create request body with required flag set to false', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Optional request'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      required: false
    })

    assertEquals(requestBody.required, false)
  })

  await t.step('should create request body with empty extension fields', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      extensionFields: {}
    })

    assertEquals(requestBody.extensionFields, {})
  })
})

Deno.test('OasRequestBody - Type Methods', async t => {
  await t.step('isRef() should always return false', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })
    assertEquals(requestBody.isRef(), false)
  })

  await t.step('resolve() should return self', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })
    assertEquals(requestBody.resolve(), requestBody)
  })

  await t.step('resolveOnce() should return self', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })
    assertEquals(requestBody.resolveOnce(), requestBody)
  })
})

Deno.test('OasRequestBody - toSchema()', async t => {
  await t.step('should extract schema for default application/json media type', () => {
    // The schema of a body or a response is a ref: the parser makes it a component.
    const { ref } = toSchemaRefs(() => ({
      Text: new OasString({ ...fillers.OasString, description: new Present('Test schema') })
    }))
    const schema = ref('Text')
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(schema)
        })
      }
    })

    const extractedSchema = requestBody.toSchema()
    assertEquals(extractedSchema, new Present(schema))
  })

  await t.step('should extract schema for custom media type', () => {
    const { ref } = toSchemaRefs(() => ({
      Json: new OasString({ ...fillers.OasString, description: new Present('JSON schema') }),
      Xml: new OasString({ ...fillers.OasString, description: new Present('XML schema') })
    }))
    const jsonSchema = ref('Json')
    const xmlSchema = ref('Xml')
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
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

    assertEquals(requestBody.toSchema('application/json'), new Present(jsonSchema))
    assertEquals(requestBody.toSchema('application/xml'), new Present(xmlSchema))
  })

  await t.step('should return nothing for missing media type', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    assertEquals(requestBody.toSchema('application/xml'), nothing)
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
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(schemaRef)
        })
      }
    })

    const extractedSchema = requestBody.toSchema()
    assertEquals(extractedSchema, new Present(schemaRef))
  })

  await t.step('should return nothing when media type has no schema', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json'
        })
      }
    })

    assertEquals(requestBody.toSchema(), nothing)
  })

  await t.step('should extract schema for multipart/form-data', () => {
    const { ref } = toSchemaRefs(() => ({
      Upload: new OasObject({
        ...fillers.OasObject,
        properties: {
          file: new OasString({ ...fillers.OasString, format: new Present('binary') }),
          filename: new OasString(fillers.OasString)
        }
      })
    }))
    const formSchema = ref('Upload')
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'multipart/form-data': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'multipart/form-data',
          schema: new Present(formSchema)
        })
      }
    })

    assertEquals(requestBody.toSchema('multipart/form-data'), new Present(formSchema))
  })
})

Deno.test('OasRequestBody - toJsonSchema()', async t => {
  const options = createMockOptions()

  await t.step('should convert request body with all fields to JSON', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('User creation'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      required: true
    })

    const jsonSchema = toJsonSchema(requestBody, options)

    assertEquals(jsonSchema.description, 'User creation')
    assertExists(jsonSchema.content)
    assertEquals(jsonSchema.required, true)
  })

  await t.step('should convert request body with minimal fields', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    const jsonSchema = toJsonSchema(requestBody, options)

    assertEquals(jsonSchema.description, undefined)
    assertExists(jsonSchema.content)
    assertEquals(jsonSchema.required, undefined)
  })

  await t.step('should convert multiple content types properly', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Multi-format'),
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

    const jsonSchema = toJsonSchema(requestBody, options)

    assertExists(jsonSchema.content)
    assertExists(jsonSchema.content['application/json'])
    assertExists(jsonSchema.content['application/xml'])
    assertExists(jsonSchema.content['text/plain'])
  })

  await t.step('should handle required flag true', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      required: true
    })

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.required, true)
  })

  await t.step('should handle required flag false', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      required: false
    })

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.required, false)
  })

  await t.step('should handle undefined required flag', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.required, undefined)
  })

  await t.step('should handle undefined description', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.description, undefined)
  })
})

Deno.test('OasRequestBody - Integration Tests', async t => {
  const options = createMockOptions()

  await t.step('should handle file upload with multipart/form-data', () => {
    const { ref, schemas } = toSchemaRefs(() => ({
      Upload: new OasObject({
        ...fillers.OasObject,
        properties: {
          file: new OasString({ ...fillers.OasString, format: new Present('binary') }),
          filename: new OasString(fillers.OasString),
          description: new OasString(fillers.OasString)
        },
        required: ['file', 'filename']
      })
    }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('File upload'),
      required: true,
      content: {
        'multipart/form-data': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'multipart/form-data',
          schema: new Present(ref('Upload'))
        }),
        'application/octet-stream': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/octet-stream',
          schema: new Present(toSchemaRef(new OasString({ ...fillers.OasString, format: new Present('binary') })))
        })
      }
    })

    assertEquals(requestBody.description, new Present('File upload'))
    assertEquals(requestBody.required, true)
    assertExists(requestBody.content['multipart/form-data'])
    assertExists(requestBody.content['application/octet-stream'])

    const schema = requestBody.toSchema('multipart/form-data')
    assert(Present.is(schema))
    assertEquals(schema.inner.oasType, 'ref')
    assertEquals(schema.inner.resolve(), schemas.Upload)
  })

  await t.step('should handle request body with OasRef schema', () => {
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

    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Create user'),
      required: true,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(schemaRef)
        })
      }
    })

    const jsonSchema = toJsonSchema(requestBody, options)
    assertExists(jsonSchema.content)
    assertExists(jsonSchema.content['application/json'])
  })

  await t.step('should handle request body with extension fields', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Extended request'),
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      },
      extensionFields: {
        'x-custom-property': 'custom value',
        'x-metadata': {
          version: '1.0',
          deprecated: false
        }
      }
    })

    assertEquals(requestBody.extensionFields?.['x-custom-property'], 'custom value')
    assertExists(requestBody.extensionFields?.['x-metadata'])
  })

  await t.step('should handle form-urlencoded request body', () => {
    const { ref, schemas } = toSchemaRefs(() => ({
      Login: new OasObject({
        ...fillers.OasObject,
        properties: {
          username: new OasString(fillers.OasString),
          password: new OasString(fillers.OasString),
          rememberMe: new OasString(fillers.OasString)
        },
        required: ['username', 'password']
      })
    }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Form submission'),
      required: true,
      content: {
        'application/x-www-form-urlencoded': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/x-www-form-urlencoded',
          schema: new Present(ref('Login'))
        })
      }
    })

    const schema = requestBody.toSchema('application/x-www-form-urlencoded')
    assert(Present.is(schema))
    assertEquals(schema.inner.oasType, 'ref')
    assertEquals(schema.inner.resolve(), schemas.Login)
  })

  await t.step('should handle complex nested request body schema', () => {
    const { ref, schemas } = toSchemaRefs(ref => ({
      Customer: new OasObject({ ...fillers.OasObject, properties: { id: new OasString(fillers.OasString), email: new OasString(fillers.OasString) } }),
      Item: new OasObject({ ...fillers.OasObject, properties: { productId: new OasString(fillers.OasString), quantity: new OasInteger({ ...fillers.OasInteger, minimum: new Present(1) }) } }),
      Order: new OasObject({
        ...fillers.OasObject,
        properties: { customer: ref('Customer'), items: ref('Item') },
        required: ['customer', 'items']
      })
    }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Order creation'),
      required: true,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(ref('Order'))
        })
      }
    })

    const schema = requestBody.toSchema()
    assert(Present.is(schema))
    assertEquals(schema.inner.oasType, 'ref')
    assertEquals(schema.inner.resolve(), schemas.Order)

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.required, true)
    assertExists(jsonSchema.content['application/json'])
  })

  await t.step('should handle optional request body for PATCH operations', () => {
    const { ref } = toSchemaRefs(() => ({
      UserPatch: new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString), email: new OasString(fillers.OasString) } })
    }))
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Partial update'),
      required: false,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(ref('UserPatch'))
        })
      }
    })

    assertEquals(requestBody.required, false)
    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(jsonSchema.required, false)
  })

  await t.step('should maintain oasType property', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })

    assertEquals(requestBody.oasType, 'requestBody')

    // Verify oasType is not changed by methods
    requestBody.resolve()
    assertEquals(requestBody.oasType, 'requestBody')

    requestBody.resolveOnce()
    assertEquals(requestBody.oasType, 'requestBody')
  })

  await t.step('should handle binary content types', () => {
    const requestBody = new OasRequestBody({
      ...fillers.OasRequestBody,
      description: new Present('Binary data upload'),
      required: true,
      content: {
        'application/octet-stream': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/octet-stream',
          schema: new Present(toSchemaRef(new OasString({ ...fillers.OasString, format: new Present('binary') })))
        }),
        'image/png': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'image/png',
          schema: new Present(toSchemaRef(new OasString({ ...fillers.OasString, format: new Present('binary') })))
        }),
        'application/pdf': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/pdf',
          schema: new Present(toSchemaRef(new OasString({ ...fillers.OasString, format: new Present('binary') })))
        })
      }
    })

    assertExists(requestBody.content['application/octet-stream'])
    assertExists(requestBody.content['image/png'])
    assertExists(requestBody.content['application/pdf'])

    const jsonSchema = toJsonSchema(requestBody, options)
    assertEquals(Object.keys(jsonSchema.content).length, 3)
  })
})
