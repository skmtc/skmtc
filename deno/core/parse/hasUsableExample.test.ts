import { assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toExamplesV3 as toExamplesV30 } from '@/parse/v3-0/example/toExamplesV3.ts'
import { toExamplesV3 as toExamplesV31 } from '@/parse/v3-1/example/toExamplesV3.ts'
import { toExamplesV3 as toExamplesV32 } from '@/parse/v3-2/example/toExamplesV3.ts'

// `examples` wins over a singular `example` only when one of its entries is
// usable: a `$ref`, or an entry with a value field the version reads.

type Examples = Record<string, OpenAPIV3.ExampleObject | OpenAPIV3.ReferenceObject>

const noValue = { summary: 'An order' }

/** Entries with `dataValue`, or of the wrong type, do not fit the input type. */
const toExamples = (examples: unknown): Examples => JSON.parse(JSON.stringify(examples))

const trees = [
  { dialect: '3.0', toExamplesV3: toExamplesV30, dataValueKeeps: 'example' },
  { dialect: '3.1', toExamplesV3: toExamplesV31, dataValueKeeps: 'example' },
  { dialect: '3.2', toExamplesV3: toExamplesV32, dataValueKeeps: 'examples' }
]

for (const { dialect, toExamplesV3, dataValueKeeps } of trees) {
  const toKept = (examples: Examples, example?: unknown) => {
    const context = new ParseContext({
      input: {
        type: 'oas',
        value: {
          openapi: '3.0.0',
          info: { title: 't', version: '0' },
          paths: {},
          components: { examples: { Order: { value: { id: 2 } } } }
        }
      },
      logger: new log.Logger('test', 'ERROR'),
      silent: true
    })

    const result = toExamplesV3({
      example,
      examples,
      holderName: 'application/json',
      stackTrail: new StackTrail(['TEST']),
      context
    })

    return {
      keys: Object.keys(result ?? {}),
      messages: context.issues
        .filter(({ type }) => type === 'EXAMPLE_AND_EXAMPLES_DEFINED')
        .map(({ message }) => message)
    }
  }

  const using = (kept: string) => [
    `Both example and examples are defined for application/json; using ${kept}`
  ]

  Deno.test(`${dialect} example is kept when no entry of examples has a value`, () => {
    assertEquals(toKept({ first: noValue }, { id: 1 }), { keys: ['_default'], messages: using('example') })
  })

  Deno.test(`${dialect} an entry that is not an object is not usable`, () => {
    assertEquals(toKept(toExamples({ first: null, second: 'text' }), { id: 1 }), {
      keys: ['_default'],
      messages: using('example')
    })
  })

  for (const [field, entry] of Object.entries({
    value: { value: { id: 2 } },
    'a null value': { value: null },
    externalValue: { externalValue: 'https://example.com/order.json' },
    $ref: { $ref: '#/components/examples/Order' }
  })) {
    Deno.test(`${dialect} examples is kept whole when one entry has ${field}`, () => {
      assertEquals(toKept({ first: noValue, second: entry }, { id: 1 }), {
        keys: ['first', 'second'],
        messages: using('examples')
      })
    })
  }

  Deno.test(`${dialect} an entry with only dataValue keeps ${dataValueKeeps}`, () => {
    assertEquals(toKept(toExamples({ first: { dataValue: { id: 2 } } }), { id: 1 }), {
      keys: dataValueKeeps === 'examples' ? ['first'] : ['_default'],
      messages: using(dataValueKeeps)
    })
  })

  Deno.test(`${dialect} an entry with only serializedValue keeps example`, () => {
    assertEquals(toKept(toExamples({ first: { serializedValue: '{"id":2}' } }), { id: 1 }), {
      keys: ['_default'],
      messages: using('example')
    })
  })

  Deno.test(`${dialect} examples with no value stays when there is no example`, () => {
    assertEquals(toKept({ first: noValue }), { keys: ['first'], messages: [] })
  })
}
