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
import { OasInfo } from '@/oas/info/Info.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { OasSecurityRequirement } from '@/oas/securityRequirement/SecurityRequirement.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toOasParsedDocument } from '@/types/SkmtcDocument.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

// `OasRef` now takes the SkmtcParsedDocument wrapper, but
// `OasSecurityRequirement` still takes a raw `OasDocument` — so this
// test needs both shapes. Same underlying instance, just wrapped or
// not depending on the consumer.
const fakeOasDoc = new OasDocument({
  openapi: '3.0.0',
  info: new OasInfo({ ...fillers.OasInfo, title: 'Test API', version: '1.0.0' }),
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
            ...fillers.OasOperation,
            path: '/store/inventory',
            method: 'get',
            description: new Present('Returns a map of status codes to quantities'),
            operationId: new Present('getInventory'),
            pathItem: new Present(new OasPathItem(fillers.OasPathItem)),
            responses: {
              '200': new OasResponse({
                ...fillers.OasResponse,
                content: {
                  'application/json': new OasMediaType({
                    ...fillers.OasMediaType,
                    mediaType: 'application/json',
                    schema: new Present(new OasRef(
                      { refType: 'schema', $ref: '#/components/schemas/GetApiStoreInventoryResponse' },
                      fakeParsedDoc
                    ))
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
            ...fillers.OasOperation,
            path: '/store/order',
            method: 'post',
            description: new Present('Place a new order in the store'),
            operationId: new Present('placeOrder'),
            pathItem: new Present(new OasPathItem(fillers.OasPathItem)),
            requestBody: new Present(new OasRequestBody({
              ...fillers.OasRequestBody,
              content: {
                'application/json': new OasMediaType({
                  ...fillers.OasMediaType,
                  mediaType: 'application/json',
                  schema: new Present(new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  ))
                }),
                'application/xml': new OasMediaType({
                  ...fillers.OasMediaType,
                  mediaType: 'application/xml',
                  schema: new Present(new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  ))
                }),
                'application/x-www-form-urlencoded': new OasMediaType({
                  ...fillers.OasMediaType,
                  mediaType: 'application/x-www-form-urlencoded',
                  schema: new Present(new OasRef(
                    {
                      refType: 'schema',
                      $ref: '#/components/schemas/Order'
                    },
                    fakeParsedDoc
                  ))
                })
              }
            })),
            responses: {
              '200': new OasResponse({
                ...fillers.OasResponse,
                description: new Present('successful operation'),
                content: {
                  'application/json': new OasMediaType({
                    ...fillers.OasMediaType,
                    mediaType: 'application/json',
                    schema: new Present(new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    ))
                  })
                }
              }),
              '405': new OasResponse({
                ...fillers.OasResponse,
                description: new Present('Invalid input')
              })
            },
            summary: new Present('Place an order for a pet'),
            tags: ['store']
          }),
          new OasOperation({
            ...fillers.OasOperation,
            path: '/store/order/{orderId}',
            method: 'get',
            description:
              new Present('For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.'),
            operationId: new Present('getOrderById'),
            parameters: [
              new OasParameter({
                ...fillers.OasParameter,
                name: 'orderId',
                location: 'path',
                description: new Present('ID of order that needs to be fetched'),
                required: true,
                style: new Present('simple'),
                explode: false,
                schema: new Present(new OasInteger({
                  ...fillers.OasInteger,
                  format: new Present('int64'),
                  nullable: undefined
                }))
              })
            ],
            pathItem: new Present(new OasPathItem(fillers.OasPathItem)),
            responses: {
              '200': new OasResponse({
                ...fillers.OasResponse,
                content: {
                  'application/xml': new OasMediaType({
                    ...fillers.OasMediaType,
                    mediaType: 'application/xml',
                    schema: new Present(new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    ))
                  }),
                  'application/json': new OasMediaType({
                    ...fillers.OasMediaType,
                    mediaType: 'application/json',
                    schema: new Present(new OasRef(
                      {
                        refType: 'schema',
                        $ref: '#/components/schemas/Order'
                      },
                      fakeParsedDoc
                    ))
                  })
                },
                description: new Present('successful operation')
              }),
              '400': new OasResponse({
                ...fillers.OasResponse,
                description: new Present('Invalid ID supplied')
              }),
              '404': new OasResponse({
                ...fillers.OasResponse,
                description: new Present('Order not found')
              })
            },
            summary: new Present('Find purchase order by ID'),
            tags: ['store']
          }),
          new OasOperation({
            ...fillers.OasOperation,
            description:
              new Present('For valid response try integer IDs with value < 1000. Anything above 1000 or nonintegers will generate API errors'),
            method: 'delete',
            operationId: new Present('deleteOrder'),
            parameters: [
              new OasParameter({
                ...fillers.OasParameter,
                name: 'orderId',
                location: 'path',
                description: new Present('ID of the order that needs to be deleted'),
                required: true,
                style: new Present('simple'),
                explode: false,
                schema: new Present(new OasInteger({
                  ...fillers.OasInteger,
                  format: new Present('int64'),
                  nullable: undefined
                }))
              })
            ],
            path: '/store/order/{orderId}',
            pathItem: new Present(new OasPathItem(fillers.OasPathItem)),
            requestBody: nothing,
            responses: {
              '400': new OasResponse({
                ...fillers.OasResponse,
                description: new Present('Invalid ID supplied')
              }),
              '404': new OasResponse({
                ...fillers.OasResponse,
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
