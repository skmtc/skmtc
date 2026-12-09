import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import type { RefName } from '@/types/RefName.ts'

// The CLI reads a document as JSON. Another reader, such as a YAML reader with
// the default schema, gives a `Date` for `example: 2024-01-15`. An OAS class
// holds JSON only, so the parser leaves such a value out, with a warning.
const date = 'a date'

const parse = (openapi: string, schemas: Record<string, unknown>) => {
  // The reviver puts a `Date` at each place that names one, as a YAML reader does.
  const document = JSON.parse(
    JSON.stringify({ openapi, info: { title: 't', version: '0' }, paths: {}, components: { schemas } }),
    (_key, value) => (value === date ? new Date('2024-01-15T00:00:00.000Z') : value)
  )
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const result = context.parse(new StackTrail(['TEST']))
  assert(result.type === 'oas')

  const issues = context.issues
    .filter(({ type }) => type === 'INVALID_EXAMPLE' || type === 'INVALID_DEFAULT')
    .map(({ type, location }) => `${type} ${location}`)

  return { schemas: result.value.components.schemas, issues }
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} an example or default that is not JSON is left out of a union, with a warning`, () => {
    const { schemas, issues } = parse(openapi, {
      Either: { oneOf: [{ type: 'string' }, { type: 'integer' }], example: date, default: date },
      Kept: { oneOf: [{ type: 'string' }, { type: 'integer' }], example: 'a', default: 1 }
    })

    const either = schemas[('Either' as RefName)].resolve()
    const kept = schemas[('Kept' as RefName)].resolve()

    assert(either.type === 'union' && kept.type === 'union')
    assertEquals([either.example, either.default], [nothing, nothing])
    assertEquals([kept.example, kept.default], [new Present('a'), new Present(1)])
    assertEquals(issues, [
      'INVALID_EXAMPLE TEST:components:schemas:Either:oneOf:example',
      'INVALID_DEFAULT TEST:components:schemas:Either:oneOf:default'
    ])
  })

  Deno.test(`${openapi} an example that is not JSON is left out of a schema with no type, with a warning`, () => {
    const { schemas, issues } = parse(openapi, {
      Any: { description: 'Any value', example: date },
      Null: { description: 'Any value', example: null }
    })

    const any = schemas[('Any' as RefName)].resolve()
    const nullExample = schemas[('Null' as RefName)].resolve()

    assert(any.type === 'unknown' && nullExample.type === 'unknown')
    assertEquals(any.example, nothing)
    // `null` is a value, and a schema with no type takes it.
    assertEquals(nullExample.example, new Present(null))
    assertEquals(issues, ['INVALID_EXAMPLE TEST:components:schemas:Any:example'])
  })

  Deno.test(`${openapi} an example that is not JSON next to a reference to a union is a skipped keyword`, () => {
    const { schemas } = parse(openapi, {
      Either: { oneOf: [{ type: 'string' }, { type: 'integer' }], example: 'a' },
      Site: { allOf: [{ $ref: '#/components/schemas/Either' }], example: date }
    })

    const site = schemas[('Site' as RefName)]

    assert(site.isRef())
    assertEquals(site.toSkippedSiblings(), ['example'])

    const resolved = site.resolve()

    assert(resolved.type === 'union')
    assertEquals(resolved.example, new Present('a'))
  })
}
