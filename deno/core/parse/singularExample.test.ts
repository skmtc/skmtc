import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { SINGULAR_EXAMPLE_KEY } from '@/mod.ts'
import { toHeadersV3 as toHeadersV30 } from '@/parse/v3-0/header/toHeadersV3.ts'
import { toHeadersV3 as toHeadersV31 } from '@/parse/v3-1/header/toHeadersV3.ts'
import { toHeadersV3 as toHeadersV32 } from '@/parse/v3-2/header/toHeadersV3.ts'
import { toMediaTypeItemsV3 as toMediaTypeItemsV30 } from '@/parse/v3-0/mediaType/toMediaTypeItemV3.ts'
import { toMediaTypeItemsV3 as toMediaTypeItemsV31 } from '@/parse/v3-1/mediaType/toMediaTypeItemV3.ts'
import { toMediaTypeItemsV3 as toMediaTypeItemsV32 } from '@/parse/v3-2/mediaType/toMediaTypeItemV3.ts'
import { toParameterListV3 as toParameterListV30 } from '@/parse/v3-0/parameter/toParameterV3.ts'
import { toParameterListV3 as toParameterListV31 } from '@/parse/v3-1/parameter/toParameterV3.ts'
import { toParameterListV3 as toParameterListV32 } from '@/parse/v3-2/parameter/toParameterV3.ts'
import { toComponentsV3 as toComponentsV30 } from '@/parse/v3-0/components/toComponentsV3.ts'
import { toComponentsV3 as toComponentsV31 } from '@/parse/v3-1/components/toComponentsV3.ts'
import { toComponentsV3 as toComponentsV32 } from '@/parse/v3-2/components/toComponentsV3.ts'

// A singular `example` is in the `examples` map under one key in every holder.
// The warning about `example` next to `examples` still names the holder.

const toContext = () =>
  new ParseContext({
    input: {
      type: 'oas',
      value: { openapi: '3.0.0', info: { title: 't', version: '0' }, paths: {} }
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

const trees = [
  {
    dialect: '3.0',
    toMediaTypeItemsV3: toMediaTypeItemsV30,
    toParameterListV3: toParameterListV30,
    toHeadersV3: toHeadersV30,
    toComponentsV3: toComponentsV30
  },
  {
    dialect: '3.1',
    toMediaTypeItemsV3: toMediaTypeItemsV31,
    toParameterListV3: toParameterListV31,
    toHeadersV3: toHeadersV31,
    toComponentsV3: toComponentsV31
  },
  {
    dialect: '3.2',
    toMediaTypeItemsV3: toMediaTypeItemsV32,
    toParameterListV3: toParameterListV32,
    toHeadersV3: toHeadersV32,
    toComponentsV3: toComponentsV32
  }
]

Deno.test('SINGULAR_EXAMPLE_KEY is exported from core as _default', () => {
  assertEquals(SINGULAR_EXAMPLE_KEY, '_default')
})

for (const { dialect, toMediaTypeItemsV3, toParameterListV3, toHeadersV3, toComponentsV3 } of trees) {
  Deno.test(`${dialect} the warning about example next to examples names the holder`, () => {
    const context = toContext()
    const stackTrail = new StackTrail(['TEST'])
    const both = { example: 1, examples: { first: { value: 2 } } }

    toMediaTypeItemsV3({ content: { 'application/json': both }, stackTrail, context })
    toParameterListV3({
      parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' }, ...both }],
      stackTrail,
      context
    })
    toHeadersV3({
      headers: { 'X-Total-Count': { schema: { type: 'integer' }, ...both } },
      stackTrail,
      context
    })

    assertEquals(
      context.issues.map(({ type, message }) => ({ type, message })),
      ['application/json', 'limit-query', 'X-Total-Count'].map(holder => ({
        type: 'EXAMPLE_AND_EXAMPLES_DEFINED',
        message: `Both example and examples are defined for ${holder}; using examples`
      }))
    )
  })

  Deno.test(`${dialect} components.examples keeps the names of the document`, () => {
    const context = toContext()
    const components = toComponentsV3({
      components: { examples: { Order: { value: { id: 1 } }, NoValue: { summary: 'An order' } } },
      stackTrail: new StackTrail(['TEST']),
      context
    })

    assert(components)
    assertEquals(Object.keys(components.examples), ['Order', 'NoValue'])
    assertEquals(context.issues, [])
  })
}
