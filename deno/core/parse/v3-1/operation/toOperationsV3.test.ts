import { assertEquals } from '@std/assert/equals'
import { mockParseContext, toRefParseContextStub } from '@/test/mockParseContext.ts'
import { toOperationsV3 } from './toOperationsV3.ts'
import { mockPaths } from '@/oas/operation/mocks.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasPathItem } from '@/oas/pathItem/PathItem.ts'
import { OasResponse } from '@/oas/response/Response.ts'
import { OasRequestBody } from '@/oas/requestBody/RequestBody.ts'
import { OasParameter } from '@/oas/parameter/Parameter.ts'
import { OasInteger } from '@/oas/integer/Integer.ts' // Assuming this is where OasInteger is imported
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { OasSecurityRequirement } from '@/oas/securityRequirement/SecurityRequirement.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toOasParsedDocument } from '@/types/SkmtcDocument.ts'
import { Present } from '@/dsl/Nothing.ts'

// `OasRef` now takes the SkmtcParsedDocument wrapper, but
// `OasSecurityRequirement` still takes a raw `OasDocument` — so this
// test needs both shapes. Same underlying instance, just wrapped or
// not depending on the consumer.
const fakeOasDoc = new OasDocument({
  openapi: '3.0.0',
  info: new OasInfo({ ...OasInfo.filler, title: 'Test API', version: '1.0.0' }),
  operations: []
})
const fakeParsedDoc = toRefParseContextStub(toOasParsedDocument(fakeOasDoc))
Deno.test({
  name: 'Parse operations',
  ignore: true,
  fn: () => {
    const stackTrail = new StackTrail(['TEST'])
    const operations = toOperationsV3({
      paths: mockPaths,
      stackTrail,
      context: mockParseContext as unknown as ParseContextType
    })

    assertEquals(
      JSON.stringify(operations, null, 2),
      JSON.stringify(
        [
          new OasOperation({
            ...OasOperation.filler,
            path: '/store/inventory',
            method: 'get',
            description: new Present('Returns a map of status codes to quantities'),
            operationId: 'getInventory',
            pathItem: new OasPathItem(OasPathItem.filler),
            responses: {
              '200': new OasResponse({
                ...OasResponse.filler,
                content: {
                  'application/json': new OasMediaType({
                    mediaType: 'application/json',
                    schema: new OasObject({
                      ...OasObject.filler,
                      additionalProperties: new OasInteger({
                        ...OasInteger.filler,
                        format: new Present('int32'),
                        nullable: undefined
                      }),
                      nullable: undefined
                    })
                  })
                },
                description: new Present('successful operation')
              })
            },
            summary: new Present('Returns pet inventories by status'),
            tags: ['store'],
            security: new Present([
              new OasSecurityRequirement(
                {
                  requirement: {
                    api_key: []
                  }
                },
                fakeOasDoc
              )
            ])
          }),
          new OasOperation({
            ...OasOperation.filler,
            path: '/store/order',
            method: 'post',
            description: new Present('Place a new order in the store'),
            operationId: 'placeOrder',
            pathItem: new OasPathItem(OasPathItem.filler),
            requestBody: new OasRequestBody({
              ...OasRequestBody.filler,
              content: {
                'application/json': new OasMediaType({
                  mediaType: 'application/json',
                  schema: new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  )
                }),
                'application/xml': new OasMediaType({
                  mediaType: 'application/xml',
                  schema: new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  )
                }),
                'application/x-www-form-urlencoded': new OasMediaType({
                  mediaType: 'application/x-www-form-urlencoded',
                  schema: new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  )
                })
              }
            }),
            responses: {
              '200': new OasResponse({
                ...OasResponse.filler,
                description: new Present('successful operation'),
                content: {
                  'application/json': new OasMediaType({
                    mediaType: 'application/json',
                    schema: new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    )
                  })
                }
              }),
              '405': new OasResponse({
                ...OasResponse.filler,
                description: new Present('Invalid input')
              })
            },
            summary: new Present('Place an order for a pet'),
            tags: ['store']
          }),
          new OasOperation({
            ...OasOperation.filler,
            path: '/store/order/{orderId}',
            method: 'get',
            description:
              new Present('For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.'),
            operationId: 'getOrderById',
            parameters: [
              new OasParameter({
                name: 'orderId',
                location: 'path',
                description: new Present('ID of order that needs to be fetched'),
                required: true,
                style: 'simple',
                explode: false,
                schema: new OasInteger({
                  ...OasInteger.filler,
                  format: new Present('int64'),
                  nullable: undefined
                })
              })
            ],
            pathItem: new OasPathItem(OasPathItem.filler),
            responses: {
              '200': new OasResponse({
                ...OasResponse.filler,
                content: {
                  'application/xml': new OasMediaType({
                    mediaType: 'application/xml',
                    schema: new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    )
                  }),
                  'application/json': new OasMediaType({
                    mediaType: 'application/json',
                    schema: new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    )
                  })
                },
                description: new Present('successful operation')
              }),
              '400': new OasResponse({
                ...OasResponse.filler,
                description: new Present('Invalid ID supplied')
              }),
              '404': new OasResponse({
                ...OasResponse.filler,
                description: new Present('Order not found')
              })
            },
            summary: new Present('Find purchase order by ID'),
            tags: ['store']
          }),
          new OasOperation({
            ...OasOperation.filler,
            description:
              new Present('For valid response try integer IDs with value < 1000. Anything above 1000 or nonintegers will generate API errors'),
            method: 'delete',
            operationId: 'deleteOrder',
            parameters: [
              new OasParameter({
                name: 'orderId',
                location: 'path',
                description: new Present('ID of the order that needs to be deleted'),
                required: true,
                style: 'simple',
                explode: false,
                schema: new OasInteger({
                  ...OasInteger.filler,
                  format: new Present('int64'),
                  nullable: undefined
                })
              })
            ],
            path: '/store/order/{orderId}',
            pathItem: new OasPathItem(OasPathItem.filler),
            requestBody: undefined,
            responses: {
              '400': new OasResponse({
                ...OasResponse.filler,
                description: new Present('Invalid ID supplied')
              }),
              '404': new OasResponse({
                ...OasResponse.filler,
                description: new Present('Order not found')
              })
            },
            summary: new Present('Delete purchase order by ID'),
            tags: ['store']
          })
        ],
        null,
        2
      )
    )
  }
})
