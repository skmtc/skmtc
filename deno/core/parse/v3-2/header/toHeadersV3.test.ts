import { Present } from '@/dsl/Nothing.ts'
import { mockParseContext } from '@/test/mockParseContext.ts'
import { toHeadersV3 } from './toHeadersV3.ts'
import { assertEquals } from '@std/assert/equals'
import { assert } from '@std/assert'
import { OasHeader } from '@/oas/header/Header.ts'
import { OasExample } from '@/oas/example/Example.ts'
import { OasString } from '@/oas/string/String.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toHeadersV3 - undefined headers', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toHeadersV3({
    stackTrail,
    headers: {
      'x-test': {
        schema: {
          type: 'string'
        }
      }
    },
    context: mockParseContext
  })

  assertEquals(result, {
    'x-test': new OasHeader({
      ...fillers.OasHeader,
      schema: new Present(new OasString(fillers.OasString))
    })
  })
})

Deno.test('toHeadersV3 - threads the singular example through, keyed _default', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toHeadersV3({
    stackTrail,
    headers: { 'X-Total-Count': { schema: { type: 'integer' }, example: 42 } },
    context: mockParseContext
  })

  const header = result?.['X-Total-Count']
  assert(header instanceof OasHeader)
  assertEquals(header.examples, { _default: new OasExample({ ...fillers.OasExample, value: new Present(42) }) })
})
