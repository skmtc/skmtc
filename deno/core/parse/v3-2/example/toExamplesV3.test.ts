import { mockParseContext } from '@/test/mockParseContext.ts'
import { toExampleV3, toExamplesV3 } from './toExamplesV3.ts'
import { assertEquals } from '@std/assert/equals'
import { assert } from '@std/assert'
import { OasExample } from '@/oas/example/Example.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { ParseContext } from '@/context/ParseContext.ts'
import * as log from '@std/log'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toExamplesV3 - no examples', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toExamplesV3({
    example: undefined,
    examples: undefined,
    holderName: 'test',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, undefined)
})

Deno.test('toExamplesV3 - singular example is a literal value', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toExamplesV3({
    example: 'test',
    examples: undefined,
    holderName: 'test',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    _default: new OasExample({ ...fillers.OasExample, value: new Present('test') })
  })
})

Deno.test('toExamplesV3 - singular example keeps an object value whole', () => {
  const stackTrail = new StackTrail(['TEST'])
  // The literal happens to have a `value` key. It is still the example itself,
  // not an Example Object to unwrap.
  const result = toExamplesV3({
    example: { id: 1, value: 'inner' },
    examples: undefined,
    holderName: 'application/json',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    _default: new OasExample({ ...fillers.OasExample, value: new Present({ id: 1, value: 'inner' }) })
  })
})

Deno.test('toExamplesV3 - singular example keeps falsy values', () => {
  const stackTrail = new StackTrail(['TEST'])

  for (const value of [false, 0, '', null]) {
    const result = toExamplesV3({
      example: value,
      examples: undefined,
      holderName: 'test',
      stackTrail,
      context: mockParseContext
    })

    assertEquals(result, { _default: new OasExample({ ...fillers.OasExample, value: new Present(value) }) })
  }
})

Deno.test('toExamplesV3 - a named example keeps its externalValue', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toExamplesV3({
    example: undefined,
    examples: {
      large: { summary: 'Too big to inline', externalValue: 'https://example.com/big.json' }
    },
    holderName: 'test',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    large: new OasExample({
      ...fillers.OasExample,
      summary: new Present('Too big to inline'),
      externalValue: new Present('https://example.com/big.json')
    })
  })
})

Deno.test('toExamplesV3 - examples wins when a document declares both', () => {
  const stackTrail = new StackTrail(['TEST'])
  // Malformed input — the spec makes the two mutually exclusive. Keep the
  // richer field: a falsy singular must not discard the whole named map.
  const result = toExamplesV3({
    example: null,
    examples: {
      empty: { summary: 'No body', value: null },
      full: { summary: 'Populated', value: { id: 1 } }
    },
    holderName: 'application/json',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    empty: new OasExample({ ...fillers.OasExample, summary: new Present('No body'), value: new Present(null) }),
    full: new OasExample({ ...fillers.OasExample, summary: new Present('Populated'), value: new Present({ id: 1 }) })
  })
})

Deno.test('toExamplesV3 - an empty examples map does not discard the singular', () => {
  const stackTrail = new StackTrail(['TEST'])
  // `examples` is declared but carries nothing, so preferring it would drop the
  // one example the document does have and put nothing in its place.
  const result = toExamplesV3({
    example: { id: 1 },
    examples: {},
    holderName: 'application/json',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    _default: new OasExample({ ...fillers.OasExample, value: new Present({ id: 1 }) })
  })
})

Deno.test('toExamplesV3 - the warning names the field that was used', () => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: { openapi: '3.0.3', info: { title: 'Test', version: '1.0.0' }, paths: {} }
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  toExamplesV3({
    example: { id: 1 },
    examples: { full: { value: { id: 2 } } },
    holderName: 'application/json',
    stackTrail: new StackTrail(['TEST']),
    context
  })

  toExamplesV3({
    example: { id: 1 },
    examples: {},
    holderName: 'application/json',
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(
    context.issues
      .filter(issue => issue.type === 'EXAMPLE_AND_EXAMPLES_DEFINED')
      .map(issue => issue.message),
    [
      'Both example and examples are defined for application/json; using examples',
      'Both example and examples are defined for application/json; using example'
    ]
  )
})

Deno.test('toExamplesV3 - an empty examples map alone yields no examples', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toExamplesV3({
    example: undefined,
    examples: {},
    holderName: 'application/json',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, undefined)
})

Deno.test('toExamplesV3 - examples collection', () => {
  const stackTrail = new StackTrail(['TEST'])
  const result = toExamplesV3({
    example: undefined,
    examples: { basic: { value: 'testings' } },
    holderName: 'test',
    stackTrail,
    context: mockParseContext
  })

  assertEquals(result, {
    basic: new OasExample({ ...fillers.OasExample, value: new Present('testings') })
  })
})

const toContext = () =>
  new ParseContext({
    input: {
      type: 'oas',
      value: { openapi: '3.2.0', info: { title: 'Test', version: '1.0.0' }, paths: {} }
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

const toValueFields = (example: OasExample | OasRef<'example'>) => {
  assert(!example.isRef())
  const { value, dataValue, serializedValue, externalValue } = example
  return { value, dataValue, serializedValue, externalValue }
}

const toInvalidExampleIssues = (context: ParseContext) =>
  context.issues
    .filter(issue => issue.type === 'INVALID_EXAMPLE')
    .map(({ level, location, message }) => ({ level, location, message }))

Deno.test('toExampleV3 - reads the 3.2 dataValue and serializedValue', () => {
  const context = toContext()
  const result = toExampleV3({
    example: { summary: 'A pet', dataValue: { id: 1 }, serializedValue: '{"id":1}' },
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(toValueFields(result), {
    value: nothing,
    dataValue: new Present({ id: 1 }),
    serializedValue: new Present('{"id":1}'),
    externalValue: nothing
  })
  assertEquals(context.issues, [])
})

Deno.test('toExampleV3 - dataValue may sit next to externalValue', () => {
  const context = toContext()
  const result = toExampleV3({
    example: { dataValue: 'a', externalValue: 'https://example.com/a.txt' },
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(toValueFields(result), {
    value: nothing,
    dataValue: new Present('a'),
    serializedValue: nothing,
    externalValue: new Present('https://example.com/a.txt')
  })
  assertEquals(context.issues, [])
})

Deno.test('toExampleV3 - dataValue and value log INVALID_EXAMPLE and keep dataValue', () => {
  const context = toContext()
  const result = toExampleV3({
    example: { dataValue: 'data', value: 'value' },
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(toValueFields(result), {
    value: nothing,
    dataValue: new Present('data'),
    serializedValue: nothing,
    externalValue: nothing
  })
  assertEquals(toInvalidExampleIssues(context), [
    {
      level: 'warning',
      location: 'TEST:value',
      message:
        "Example has both 'dataValue' and 'value', which are mutually exclusive; keeping 'dataValue'"
    }
  ])
})

Deno.test('toExampleV3 - externalValue next to value or serializedValue is dropped', () => {
  const context = toContext()
  const withValue = toExampleV3({
    example: { value: 'value', externalValue: 'https://example.com/a.txt' },
    stackTrail: new StackTrail(['VALUE']),
    context
  })
  const withSerializedValue = toExampleV3({
    example: { serializedValue: 'a', externalValue: 'https://example.com/a.txt' },
    stackTrail: new StackTrail(['SERIALIZED']),
    context
  })

  assertEquals(toValueFields(withValue), {
    value: new Present('value'),
    dataValue: nothing,
    serializedValue: nothing,
    externalValue: nothing
  })
  assertEquals(toValueFields(withSerializedValue), {
    value: nothing,
    dataValue: nothing,
    serializedValue: new Present('a'),
    externalValue: nothing
  })
  assertEquals(
    toInvalidExampleIssues(context).map(({ location }) => location),
    ['VALUE:externalValue', 'SERIALIZED:externalValue']
  )
})

Deno.test('toExampleV3 - serializedValue next to value is dropped', () => {
  const context = toContext()
  const result = toExampleV3({
    example: { value: 'value', serializedValue: '"value"' },
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(toValueFields(result), {
    value: new Present('value'),
    dataValue: nothing,
    serializedValue: nothing,
    externalValue: nothing
  })
  assertEquals(
    toInvalidExampleIssues(context).map(({ location }) => location),
    ['TEST:serializedValue']
  )
})

Deno.test('toExampleV3 - a dropped value does not block the fields it conflicts with', () => {
  const context = toContext()
  // `value` loses to `dataValue`, so `serializedValue` has nothing to conflict
  // with and stays.
  const result = toExampleV3({
    example: { dataValue: 'a', value: 'a', serializedValue: '"a"' },
    stackTrail: new StackTrail(['TEST']),
    context
  })

  assertEquals(toValueFields(result), {
    value: nothing,
    dataValue: new Present('a'),
    serializedValue: new Present('"a"'),
    externalValue: nothing
  })
  assertEquals(
    toInvalidExampleIssues(context).map(({ location }) => location),
    ['TEST:value']
  )
})
