import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toResponsesV3 } from './toResponseV3.ts'
import { assertEquals } from '@std/assert/equals'
import { OasResponse } from '@/oas/response/Response.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toResponsesV3 - basic response', () => {
  const stackTrail = new StackTrail(['TEST'])
  const responses: OpenAPIV3.ResponsesObject = {
    '200': { description: 'Success' }
  }
  const oasResponses = toResponsesV3({ responses, stackTrail, context: mockParseContext })

  assertEquals(oasResponses, {
    '200': new OasResponse({ ...fillers.OasResponse, description: new Present('Success') })
  })
})
