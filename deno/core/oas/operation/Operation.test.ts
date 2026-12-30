import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'
import { omitNothing } from '@/helpers/omitNothing.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertExists } from '@std/assert'
import { OasOperation } from './Operation.ts'
import { OasParameter } from '../parameter/Parameter.ts'
import { OasRequestBody } from '../requestBody/RequestBody.ts'
import { OasResponse } from '../response/Response.ts'
import { OasMediaType } from '../mediaType/MediaType.ts'
import { OasString } from '../string/String.ts'
import { OasInteger } from '../integer/Integer.ts'
import { OasObject } from '../object/Object.ts'
import { OasExternalDocs } from '../externalDocs/ExternalDocs.ts'
import { OasServer } from '../server/Server.ts'
import { OasPathItem } from '../pathItem/PathItem.ts'
import { OasRef } from '../ref/Ref.ts'
import { OasDocument } from '../document/Document.ts'
import { OasInfo } from '../info/Info.ts'
import { OasComponents } from '../components/Components.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'
import type { RefName } from '@/types/RefName.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'
import { fillers } from '@/testing/mod.ts'

// Helper to create basic ToJsonSchemaOptions
const createMockOptions = (): ToJsonSchemaOptions => ({
  resolve: false
})

Deno.test('OasOperation', async t => {
  await t.step('constructor and property initialization', async t => {
    await t.step('should initialize with all properties provided', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        operationId: new Present('getUser'),
        summary: new Present('Get user by ID'),
        tags: ['users', 'accounts'],
        description: new Present('Retrieves a single user by their unique identifier'),
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          })
        ],
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          description: new Present('User data'),
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
            })
          }
        })),
        responses: {
          '200': new OasResponse({
            ...fillers.OasResponse,
            description: new Present('Success')
          })
        },
        security: nothing,
        deprecated: false,
        externalDocs: new Present(new OasExternalDocs({
          ...fillers.OasExternalDocs,
          url: 'https://docs.example.com'
        })),
        extensionFields: { 'x-custom': 'value' },
        servers: new Present([
          new OasServer({
            ...fillers.OasServer,
            url: 'https://api.example.com'
          })
        ])
      })

      assertEquals(operation.oasType, 'operation')
      assertEquals(operation.path, '/users/{id}')
      assertEquals(operation.method, 'get')
      assertEquals(operation.operationId, new Present('getUser'))
      assertEquals(operation.summary, new Present('Get user by ID'))
      assertEquals(operation.tags, ['users', 'accounts'])
      assertEquals(operation.description, new Present('Retrieves a single user by their unique identifier'))
      assertEquals(operation.parameters?.length, 1)
      assert(Present.is(operation.requestBody))
      assertEquals(Object.keys(operation.responses).length, 1)
      assertEquals(operation.security, nothing)
      assertEquals(operation.deprecated, false)
      assertEquals(operation.externalDocs.isNothing(), false)
      assertEquals(operation.extensionFields, { 'x-custom': 'value' })
      assertEquals(omitNothing(operation.servers)?.length, 1)
    })

    await t.step(
      'should initialize with minimal required properties (path, method, responses)',
      () => {
        const operation = new OasOperation({
          ...fillers.OasOperation,
          path: '/health',
          method: 'get',
          pathItem: nothing,
          responses: {}
        })

        assertEquals(operation.oasType, 'operation')
        assertEquals(operation.path, '/health')
        assertEquals(operation.method, 'get')
        assertEquals(operation.responses, {})
        assertEquals(operation.operationId, nothing)
        assertEquals(operation.summary, nothing)
        assertEquals(operation.tags, [])
        assertEquals(operation.description, nothing)
        assertEquals(operation.parameters, [])
        assertEquals(operation.requestBody, nothing)
        assertEquals(operation.security, nothing)
        assertEquals(operation.deprecated, false)
        assertEquals(operation.externalDocs, nothing)
        assertEquals(operation.extensionFields, {})
        assertEquals(operation.servers, nothing)
      }
    )

    await t.step('should handle optional properties correctly', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/products',
        method: 'post',
        pathItem: nothing,
        operationId: new Present('createProduct'),
        summary: new Present('Create a product'),
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      assertEquals(operation.operationId, new Present('createProduct'))
      assertEquals(operation.summary, new Present('Create a product'))
      assertEquals(operation.description, nothing)
      assertEquals(operation.tags, [])
    })

    await t.step('should handle parameters array', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/search',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'q',
            location: 'query',
            required: false,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('form'),
            explode: true
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'limit',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger(fillers.OasInteger)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      assertEquals(operation.parameters?.length, 2)
      assertEquals(operation.parameters?.[0].resolve().name, 'q')
      assertEquals(operation.parameters?.[1].resolve().name, 'limit')
    })

    await t.step('should handle requestBody property', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          required: true,
          description: new Present('User to create'),
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
            })
          }
        })),
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      assert(Present.is(operation.requestBody))
      assertEquals(operation.requestBody.inner.resolve().required, true)
      assertEquals(operation.requestBody.inner.resolve().description, new Present('User to create'))
    })

    await t.step('should handle responses object with multiple status codes', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('Success') }),
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') }),
          '500': new OasResponse({ ...fillers.OasResponse, description: new Present('Server Error') })
        }
      })

      assertEquals(Object.keys(operation.responses).length, 3)
      assertEquals(operation.responses['200'].resolve().description, new Present('Success'))
      assertEquals(operation.responses['404'].resolve().description, new Present('Not Found'))
      assertEquals(operation.responses['500'].resolve().description, new Present('Server Error'))
    })

    await t.step('should handle security requirements', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/admin/users',
        method: 'get',
        pathItem: nothing,
        security: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      assertEquals(operation.security, nothing)
    })

    await t.step('should handle extension fields (x-* properties)', () => {
      const extensionFields = {
        'x-rate-limit': 100,
        'x-category': 'user-management',
        'x-metadata': { version: '1.0' }
      }

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/api/resource',
        method: 'get',
        pathItem: nothing,
        extensionFields,
        responses: {}
      })

      assertEquals(operation.extensionFields, extensionFields)
      assertEquals(operation.extensionFields?.['x-rate-limit'], 100)
      assertEquals(operation.extensionFields?.['x-category'], 'user-management')
    })
  })

  await t.step('toSuccessResponse() method', async t => {
    await t.step('should return lowest 2xx response (200 over 201, 204)', () => {
      const response200 = new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
      const response201 = new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
      const response204 = new OasResponse({ ...fillers.OasResponse, description: new Present('No Content') })

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        responses: {
          '204': response204,
          '200': response200,
          '201': response201
        }
      })

      const successResponse = operation.toSuccessResponse()
      assertEquals(successResponse, new Present(response200))
    })

    await t.step('should handle multiple 2xx responses correctly', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') }),
          '202': new OasResponse({ ...fillers.OasResponse, description: new Present('Accepted') }),
          '204': new OasResponse({ ...fillers.OasResponse, description: new Present('No Content') })
        }
      })

      const successResponse = operation.toSuccessResponse()
      assertEquals(successResponse.map(response => response.resolve().description), new Present('Created'))
    })

    await t.step('should fall back to "default" response when no 2xx exists', () => {
      const defaultResponse = new OasResponse({ ...fillers.OasResponse, description: new Present('Default response') })

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '400': new OasResponse({ ...fillers.OasResponse, description: new Present('Bad Request') }),
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') }),
          default: defaultResponse
        }
      })

      const successResponse = operation.toSuccessResponse()
      assertEquals(successResponse, new Present(defaultResponse))
    })

    await t.step('should return nothing when no success or default response', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'delete',
        pathItem: nothing,
        responses: {
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') }),
          '500': new OasResponse({ ...fillers.OasResponse, description: new Present('Server Error') })
        }
      })

      const successResponse = operation.toSuccessResponse()
      assertEquals(successResponse, nothing)
    })

    await t.step('should handle only error responses (4xx, 5xx)', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '400': new OasResponse({ ...fillers.OasResponse, description: new Present('Bad Request') }),
          '401': new OasResponse({ ...fillers.OasResponse, description: new Present('Unauthorized') }),
          '403': new OasResponse({ ...fillers.OasResponse, description: new Present('Forbidden') }),
          '500': new OasResponse({ ...fillers.OasResponse, description: new Present('Server Error') })
        }
      })

      const successResponse = operation.toSuccessResponse()
      assertEquals(successResponse, nothing)
    })
  })

  await t.step('toSuccessResponseCode() method', async t => {
    await t.step('should return lowest 2xx status code as string', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      const code = operation.toSuccessResponseCode()
      assertEquals(code, new Present('200'))
    })

    await t.step('should handle multiple 2xx codes (200, 201, 204)', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        responses: {
          '204': new OasResponse({ ...fillers.OasResponse, description: new Present('No Content') }),
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') }),
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      const code = operation.toSuccessResponseCode()
      assertEquals(code, new Present('200'))
    })

    await t.step('should return "default" when no 2xx exists', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '400': new OasResponse({ ...fillers.OasResponse, description: new Present('Bad Request') }),
          default: new OasResponse({ ...fillers.OasResponse, description: new Present('Default') })
        }
      })

      const code = operation.toSuccessResponseCode()
      assertEquals(code, new Present('default'))
    })

    await t.step('should return undefined when no responses match', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') })
        }
      })

      const code = operation.toSuccessResponseCode()
      assertEquals(code, nothing)
    })

    await t.step('should ignore 4xx and 5xx codes', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {
          '400': new OasResponse({ ...fillers.OasResponse, description: new Present('Bad Request') }),
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') }),
          '500': new OasResponse({ ...fillers.OasResponse, description: new Present('Server Error') }),
          '503': new OasResponse({ ...fillers.OasResponse, description: new Present('Service Unavailable') })
        }
      })

      const code = operation.toSuccessResponseCode()
      assertEquals(code, nothing)
    })
  })

  await t.step('toRequestBody() method', async t => {
    await t.step('should map request body schema using provided function', () => {
      const schema = toSchemaRefs(() => ({
        Body: new OasString({ ...fillers.OasString, minLength: new Present(1) })
      })).ref('Body')
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(schema)
            })
          }
        })),
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      })

      assertEquals(result, new Present('string'))
    })

    await t.step('should use "application/json" as default media type', () => {
      const schema = toSchemaRefs(() => ({
        Body: new OasInteger({ ...fillers.OasInteger, minimum: new Present(0) })
      })).ref('Body')
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(schema)
            })
          }
        })),
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      })

      assertEquals(result, new Present('integer'))
    })

    await t.step('gives a schema that OasObject.addProperty takes', () => {
      const schema = toSchemaRefs(() => ({ Body: new OasString(fillers.OasString) })).ref('Body')
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(schema)
            })
          }
        })),
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) =>
        OasObject.empty().addProperty({ name: 'body', schema, required: true })
      )

      assert(Present.is(result))
      assertEquals(result.inner.properties.body, schema)
      assertEquals(result.inner.required, ['body'])
    })

    await t.step('should handle custom media types', () => {
      const schema = toSchemaRefs(() => ({ Body: new OasObject(fillers.OasObject) })).ref('Body')
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/xml': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/xml',
              schema: new Present(schema)
            })
          }
        })),
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      }, 'application/xml')

      assertEquals(result, new Present('object'))
    })

    await t.step('should resolve OasRef references', () => {
      const schema = toSchemaRefs(() => ({
        Body: new OasString({ ...fillers.OasString, pattern: new Present('^[A-Z]+$') })
      })).ref('Body')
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

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(requestBody),
        responses: {}
      })

      const result = operation.toRequestBody(({ requestBody }) => {
        return requestBody.required ?? false
      })

      assertEquals(result, new Present<false>(false))
    })

    await t.step('should return nothing when no request body', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'get',
        pathItem: nothing,
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      })

      assertEquals(result, nothing)
    })

    await t.step('should return nothing when media type not found', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/test',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
            })
          }
        })),
        responses: {}
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      }, 'application/xml')

      assertEquals(result, nothing)
    })
  })

  await t.step('toParams() method', async t => {
    await t.step('should return all resolved parameters', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'fields',
            location: 'query',
            required: false,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const params = operation.toParams()
      assertEquals(params.length, 2)
      assertEquals(params[0].name, 'id')
      assertEquals(params[1].name, 'fields')
    })

    await t.step('should filter by location (query)', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'limit',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger(fillers.OasInteger)),
            style: new Present('form'),
            explode: true
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'offset',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger(fillers.OasInteger)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const params = operation.toParams(['query'])
      assertEquals(params.length, 2)
      assertEquals(params[0].name, 'limit')
      assertEquals(params[1].name, 'offset')
    })

    await t.step('should filter by location (path, header)', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'Authorization',
            location: 'header',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'limit',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger(fillers.OasInteger)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const params = operation.toParams(['path', 'header'])
      assertEquals(params.length, 2)
      assertEquals(params[0].location, 'path')
      assertEquals(params[1].location, 'header')
    })

    await t.step('should handle empty parameters array', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/health',
        method: 'get',
        pathItem: nothing,
        parameters: [],
        responses: {}
      })

      const params = operation.toParams()
      assertEquals(params.length, 0)
      assertEquals(Array.isArray(params), true)
    })

    await t.step('should handle undefined parameters', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/health',
        method: 'get',
        pathItem: nothing,
        responses: {}
      })

      const params = operation.toParams()
      assertEquals(params.length, 0)
      assertEquals(Array.isArray(params), true)
    })

    await t.step(
      "should include the path item's parameters, which the operation's own replace by name and location",
      () => {
        const parameter = (name: string, location: 'path' | 'query', description: string) =>
          new OasParameter({
            ...fillers.OasParameter,
            name,
            location,
            description: new Present(description),
            required: location === 'path',
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present(location === 'path' ? 'simple' : 'form'),
            explode: location === 'query'
          })

        const operation = new OasOperation({
          ...fillers.OasOperation,
          path: '/apps/{app_id}/streams',
          method: 'get',
          // The trap: an operation that has parameters of its own still takes the path item's.
          pathItem: new Present(new OasPathItem({
            ...fillers.OasPathItem,
            parameters: [
              parameter('app_id', 'path', 'shared'),
              parameter('limit', 'query', 'shared'),
              // Same name, another location: not replaced.
              parameter('status', 'path', 'shared')
            ]
          })),
          parameters: [parameter('limit', 'query', 'own'), parameter('status', 'query', 'own')],
          responses: {}
        })

        assertEquals(
          operation.toParams().map(({ name, location, description }) => [name, location, `${description}`]),
          [
            ['app_id', 'path', 'shared'],
            ['status', 'path', 'shared'],
            ['limit', 'query', 'own'],
            ['status', 'query', 'own']
          ]
        )
        assertEquals(
          operation.toParams(['path']).map(({ name }) => name),
          ['app_id', 'status']
        )
      }
    )
  })

  await t.step('toParametersObject() method', async t => {
    await t.step('should create OasObject from parameters', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'fields',
            location: 'query',
            required: false,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const paramsObject = operation.toParametersObject()
      assertEquals(paramsObject.type, 'object')
      assertExists(paramsObject.properties)
      assertEquals(paramsObject.properties?.id !== undefined, true)
      assertEquals(paramsObject.properties?.fields !== undefined, true)
    })

    await t.step('should respect required parameter fields', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'optional',
            location: 'query',
            required: false,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const paramsObject = operation.toParametersObject()
      assertEquals(paramsObject.required?.includes('id'), true)
      assertEquals(paramsObject.required?.includes('optional'), false)
    })

    // Cloudflare's document: `account_id` in the path refers to a shared
    // identifier type that is `readOnly`. A parameter is always sent.
    await t.step('no property is readOnly, since a parameter is always sent', () => {
      const document = new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: []
      })
      const context = toRefParseContextStub({ type: 'oas', value: document })

      document.fields = {
        ...document.fields!,
        components: new OasComponents({
          schemas: {
            [('Identifier' as RefName)]: new OasString({ ...fillers.OasString, maxLength: new Present(32), readOnly: true }),
            [('Name' as RefName)]: new OasString(fillers.OasString)
          }
        })
      }

      const name = new OasRef({ refType: 'schema', $ref: '#/components/schemas/Name' }, context)
      const toParameter = (parameterName: string, schema: OasString | OasRef<'schema'>) =>
        new OasParameter({
          ...fillers.OasParameter,
          name: parameterName,
          location: 'path',
          required: true,
          schema: new Present(schema),
          style: new Present('simple'),
          explode: false
        })

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/accounts/{account_id}/zones/{zone_id}/records/{name}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          toParameter('account_id', new OasRef({ refType: 'schema', $ref: '#/components/schemas/Identifier' }, context)),
          toParameter('zone_id', new OasString({ ...fillers.OasString, readOnly: true })),
          toParameter('name', name)
        ],
        responses: {}
      })

      const { properties, required } = operation.toParametersObject()
      const accountId = properties?.account_id

      assertEquals(required, ['account_id', 'zone_id', 'name'])
      assertEquals(properties?.account_id?.isReadOnly(), false)
      assertEquals(properties?.zone_id?.isReadOnly(), false)
      // The copy keeps what the shared type says about the value.
      assertEquals(accountId instanceof OasString && accountId.maxLength.valueOr(undefined), 32)
      // A reference to a type that is not readOnly stays the reference.
      assertEquals(properties?.name === name, true)
      // The shared type does not change.
      assertEquals(document.components?.schemas?.[('Identifier' as RefName)]?.isReadOnly(), true)
    })

    // `parse.danglingRefs` keeps a reference that names nothing. It reaches no schema to read.
    await t.step('a parameter whose schema is a reference that names nothing stays that reference', () => {
      const document = new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
        operations: []
      })
      const context = toRefParseContextStub({ type: 'oas', value: document })
      const missing = new OasRef({ refType: 'schema', $ref: '#/components/schemas/Missing' }, context)
      const readOnlyMissing = new OasRef(
        { refType: 'schema', $ref: '#/components/schemas/Missing', readOnly: true },
        context
      )
      const toParameter = (parameterName: string, schema: OasRef<'schema'>) =>
        new OasParameter({
          ...fillers.OasParameter,
          name: parameterName,
          location: 'path',
          required: true,
          schema: new Present(schema),
          style: new Present('simple'),
          explode: false
        })

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/accounts/{account_id}/zones/{zone_id}',
        method: 'get',
        pathItem: nothing,
        parameters: [toParameter('account_id', missing), toParameter('zone_id', readOnlyMissing)],
        responses: {}
      })

      const { properties } = operation.toParametersObject()

      assertEquals(properties?.account_id === missing, true)
      assertEquals(properties?.zone_id === readOnlyMissing, true)
    })

    // The parser makes an object a component, so no copy of one can be a property.
    await t.step('a parameter that refers to a readOnly object stays that reference', () => {
      const { ref } = toSchemaRefs(() => ({
        Filter: new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString) }, readOnly: true })
      }))
      const filter = ref('Filter')

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'filter',
            location: 'query',
            required: true,
            schema: new Present(filter),
            style: new Present('deepObject'),
            explode: true
          })
        ],
        responses: {}
      })

      assertEquals(operation.toParametersObject().properties.filter === filter, true)
    })

    await t.step('should filter parameters by location', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'limit',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger(fillers.OasInteger)),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const paramsObject = operation.toParametersObject(['query'])
      assertEquals(paramsObject.properties?.id, undefined)
      assertExists(paramsObject.properties?.limit)
    })

    await t.step('should handle empty parameters', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/health',
        method: 'get',
        pathItem: nothing,
        parameters: [],
        responses: {}
      })

      const paramsObject = operation.toParametersObject()
      assertEquals(paramsObject.type, 'object')
      assertEquals(Object.keys(paramsObject.properties ?? {}).length, 0)
    })

    await t.step('should map parameter names to properties correctly', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/search',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'query',
            location: 'query',
            required: true,
            schema: new Present(new OasString({ ...fillers.OasString, minLength: new Present(1) })),
            style: new Present('form'),
            explode: true
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'page',
            location: 'query',
            required: false,
            schema: new Present(new OasInteger({ ...fillers.OasInteger, minimum: new Present(1) })),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {}
      })

      const paramsObject = operation.toParametersObject()
      assertExists(paramsObject.properties?.query)
      assertExists(paramsObject.properties?.page)
    })
  })

  await t.step('toJsonSchema() method', async t => {
    await t.step("should write the path item's parameters, which the operation's own replace", () => {
      const parameter = (name: string, description: string) =>
        new OasParameter({
          ...fillers.OasParameter,
          name,
          location: 'query',
          description: new Present(description),
          required: false,
          schema: new Present(new OasString(fillers.OasString)),
          style: new Present('form'),
          explode: true
        })

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/apps/{app_id}/streams',
        method: 'get',
        pathItem: new Present(new OasPathItem({
          ...fillers.OasPathItem,
          parameters: [parameter('page', 'shared'), parameter('limit', 'shared')]
        })),
        parameters: [parameter('limit', 'own')],
        responses: {}
      })

      const parameters = toJsonSchema(operation, createMockOptions()).parameters ?? []

      assertEquals(
        parameters.map(param => ('name' in param ? [param.name, param.description] : param.$ref)),
        [
          ['page', 'shared'],
          ['limit', 'own']
        ]
      )
    })

    await t.step('should convert to OpenAPI v3 OperationObject format', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        operationId: new Present('listUsers'),
        summary: new Present('List all users'),
        description: new Present('Returns a list of all users in the system'),
        tags: ['users'],
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertEquals(result.operationId, 'listUsers')
      assertEquals(result.summary, 'List all users')
      assertEquals(result.description, 'Returns a list of all users in the system')
      assertEquals(result.tags, ['users'])
      assertExists(result.responses)
    })

    await t.step('should include all standard properties', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'post',
        pathItem: nothing,
        operationId: new Present('createUser'),
        summary: new Present('Create user'),
        description: new Present('Create a new user'),
        tags: ['users'],
        deprecated: true,
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertEquals(result.operationId, 'createUser')
      assertEquals(result.summary, 'Create user')
      assertEquals(result.description, 'Create a new user')
      assertEquals(result.tags, ['users'])
      assertEquals(result.deprecated, true)
    })

    await t.step('should convert nested parameters to JSON schema', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'id',
            location: 'path',
            required: true,
            schema: new Present(new OasString(fillers.OasString)),
            style: new Present('simple'),
            explode: false
          })
        ],
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertExists(result.parameters)
      assertEquals(Array.isArray(result.parameters), true)
      assertEquals(result.parameters?.length, 1)
    })

    await t.step('should convert requestBody to JSON schema', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          required: true,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
            })
          }
        })),
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertExists(result.requestBody)
      assertEquals(typeof result.requestBody, 'object')
    })

    await t.step('should convert responses to JSON schema', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('Success') }),
          '404': new OasResponse({ ...fillers.OasResponse, description: new Present('Not Found') }),
          '500': new OasResponse({ ...fillers.OasResponse, description: new Present('Server Error') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertExists(result.responses)
      assertEquals(Object.keys(result.responses).length, 3)
      assertExists(result.responses['200'])
      assertExists(result.responses['404'])
      assertExists(result.responses['500'])
    })

    await t.step('should include extension fields', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        extensionFields: {
          'x-rate-limit': 100,
          'x-scope': 'public'
        },
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      const result = toJsonSchema(operation, createMockOptions())

      assertEquals((result as Record<string, unknown>)['x-rate-limit'], 100)
      assertEquals((result as Record<string, unknown>)['x-scope'], 'public')
    })
  })

  await t.step('property handling', async t => {
    await t.step('should handle HTTP method variations', () => {
      const methods = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head', 'trace'] as const

      methods.forEach(method => {
        const operation = new OasOperation({
          ...fillers.OasOperation,
          path: '/test',
          method,
          pathItem: nothing,
          responses: {}
        })

        assertEquals(operation.method, method)
      })
    })

    await t.step('should handle path with parameters', () => {
      const paths = [
        '/users/{id}',
        '/posts/{postId}/comments/{commentId}',
        '/api/v1/resources/{resourceId}',
        '/organizations/{orgId}/projects/{projectId}/tasks/{taskId}'
      ]

      paths.forEach(path => {
        const operation = new OasOperation({
          ...fillers.OasOperation,
          path,
          method: 'get',
          pathItem: nothing,
          responses: {}
        })

        assertEquals(operation.path, path)
      })
    })

    await t.step('should handle tags array', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        tags: ['users', 'accounts', 'public'],
        responses: {}
      })

      assertEquals(operation.tags?.length, 3)
      assertEquals(operation.tags?.[0], 'users')
      assertEquals(operation.tags?.[1], 'accounts')
      assertEquals(operation.tags?.[2], 'public')
    })

    await t.step('should handle deprecated flag', () => {
      const deprecatedOperation = new OasOperation({
        ...fillers.OasOperation,
        path: '/old-endpoint',
        method: 'get',
        pathItem: nothing,
        deprecated: true,
        responses: {}
      })

      const activeOperation = new OasOperation({
        ...fillers.OasOperation,
        path: '/new-endpoint',
        method: 'get',
        pathItem: nothing,
        deprecated: false,
        responses: {}
      })

      assertEquals(deprecatedOperation.deprecated, true)
      assertEquals(activeOperation.deprecated, false)
    })

    await t.step('should handle externalDocs property', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        externalDocs: new Present(new OasExternalDocs({
          ...fillers.OasExternalDocs,
          url: 'https://docs.example.com/users',
          description: new Present('User API documentation')
        })),
        responses: {}
      })

      const externalDocs = operation.externalDocs.valueOr(undefined)
      assertExists(externalDocs)
      assertEquals(externalDocs.url, 'https://docs.example.com/users')
      assertEquals(externalDocs.description, new Present('User API documentation'))
    })

    await t.step('should handle servers array', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'get',
        pathItem: nothing,
        servers: new Present([
          new OasServer({ ...fillers.OasServer, url: 'https://api.example.com' }),
          new OasServer({ ...fillers.OasServer, url: 'https://api-staging.example.com' })
        ]),
        responses: {}
      })

      assertEquals(omitNothing(operation.servers)?.length, 2)
      assertEquals(omitNothing(operation.servers)?.[0].url, 'https://api.example.com')
      assertEquals(omitNothing(operation.servers)?.[1].url, 'https://api-staging.example.com')
    })
  })

  await t.step('edge cases and integration', async t => {
    await t.step('should handle operation with no parameters or requestBody', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/health',
        method: 'get',
        pathItem: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('Healthy') })
        }
      })

      assertEquals(operation.parameters, [])
      assertEquals(operation.requestBody, nothing)
      assertEquals(operation.toParams().length, 0)
    })

    await t.step('should handle operation with security requirements', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/admin/dashboard',
        method: 'get',
        pathItem: nothing,
        security: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      assertEquals(operation.security, nothing)
    })

    await t.step('should work with realistic REST API scenarios', () => {
      // GET operation with query parameters
      const listOperation = new OasOperation({
        ...fillers.OasOperation,
        path: '/api/v1/users',
        method: 'get',
        pathItem: nothing,
        operationId: new Present('listUsers'),
        summary: new Present('List users'),
        tags: ['Users'],
        parameters: [
          new OasParameter({
            ...fillers.OasParameter,
            name: 'page',
            location: 'query',
            schema: new Present(new OasInteger({ ...fillers.OasInteger, minimum: new Present(1), default: new Present(1) })),
            style: new Present('form'),
            explode: true
          }),
          new OasParameter({
            ...fillers.OasParameter,
            name: 'limit',
            location: 'query',
            schema: new Present(new OasInteger({ ...fillers.OasInteger, minimum: new Present(1), maximum: new Present(100), default: new Present(20) })),
            style: new Present('form'),
            explode: true
          })
        ],
        responses: {
          '200': new OasResponse({
            ...fillers.OasResponse,
            description: new Present('List of users'),
            content: {
              'application/json': new OasMediaType({
                ...fillers.OasMediaType,
                mediaType: 'application/json',
                schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
              })
            }
          })
        }
      })

      // POST operation with request body
      const createOperation = new OasOperation({
        ...fillers.OasOperation,
        path: '/api/v1/users',
        method: 'post',
        pathItem: nothing,
        operationId: new Present('createUser'),
        summary: new Present('Create user'),
        tags: ['Users'],
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          required: true,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
            })
          }
        })),
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('User created') }),
          '400': new OasResponse({ ...fillers.OasResponse, description: new Present('Invalid input') })
        }
      })

      assertEquals(listOperation.toParams().length, 2)
      assertEquals(createOperation.toSuccessResponseCode(), new Present('201'))
    })

    await t.step('should handle operations with complex nested schemas', () => {
      const { ref } = toSchemaRefs(ref => ({
        Profile: new OasObject({ ...fillers.OasObject, properties: { name: new OasString(fillers.OasString), age: new OasInteger(fillers.OasInteger) } }),
        User: new OasObject({ ...fillers.OasObject, properties: { id: new OasString(fillers.OasString), profile: ref('Profile') } }),
        Body: new OasObject({ ...fillers.OasObject, properties: { user: ref('User') } })
      }))
      const complexSchema = ref('Body')

      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users',
        method: 'post',
        pathItem: nothing,
        requestBody: new Present(new OasRequestBody({
          ...fillers.OasRequestBody,
          content: {
            'application/json': new OasMediaType({
              ...fillers.OasMediaType,
              mediaType: 'application/json',
              schema: new Present(complexSchema)
            })
          }
        })),
        responses: {
          '201': new OasResponse({ ...fillers.OasResponse, description: new Present('Created') })
        }
      })

      const result = operation.toRequestBody(({ schema }) => {
        return schema.resolve().type
      })

      assertEquals(result, new Present('object'))
    })

    await t.step('should handle pathItem parent reference', () => {
      const operation = new OasOperation({
        ...fillers.OasOperation,
        path: '/users/{id}',
        method: 'get',
        pathItem: nothing,
        responses: {
          '200': new OasResponse({ ...fillers.OasResponse, description: new Present('OK') })
        }
      })

      assertEquals(operation.pathItem, nothing)
      assertEquals(operation.path, '/users/{id}')
    })
  })
})
