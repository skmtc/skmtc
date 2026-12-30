import { Present } from '@/dsl/Nothing.ts'
import { toSchemaRef } from '@/test/toSchemaRef.ts'
import { mockParseContext } from '@/test/mockParseContext.ts'
import { toRequestBodyV3 } from './toRequestBodiesV3.ts'
import { assertEquals } from '@std/assert/equals'
import { OasRequestBody } from '@/oas/requestBody/RequestBody.ts'
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { OasString } from '@/oas/string/String.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toRequestBodyV3 - undefined request body', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toRequestBodyV3({
    stackTrail,
    requestBody: {
      content: {
        'application/json': {
          schema: {
            type: 'string'
          }
        }
      }
    },
    context: mockParseContext
  })

  assertEquals(
    result,
    new OasRequestBody({
      ...fillers.OasRequestBody,
      content: {
        'application/json': new OasMediaType({
          ...fillers.OasMediaType,
          mediaType: 'application/json',
          schema: new Present(toSchemaRef(new OasString(fillers.OasString)))
        })
      }
    })
  )
})
