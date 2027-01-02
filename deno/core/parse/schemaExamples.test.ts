/**
 * A schema's `examples` array (JSON Schema 2020-12, OpenAPI 3.1 and 3.2): the
 * parser keeps every entry, in document order (#699). 3.0 has no `examples`
 * on a schema.
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { keepFormat, leaveAtPosition } from '@/test/mockParseContext.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { RefName } from '@/types/RefName.ts'
import { mergeSiblingKeywords, type SiblingFields, toSiblings } from '@/oas/schema/siblings.ts'
import { splitOwnKeywords } from '@/parse/keptIntersection.ts'
import { toIntersection as toIntersectionV31 } from '@/parse/v3-1/intersection/toIntersection.ts'
import { toIntersection as toIntersectionV32 } from '@/parse/v3-2/intersection/toIntersection.ts'

const schemas = {
  String: { type: 'string', examples: ['a', 'b', 'c'] },
  Number: { type: 'number', examples: [1.5, 2] },
  Integer: { type: 'integer', examples: [1, 2] },
  Boolean: { type: 'boolean', examples: [true, false] },
  Array: { type: 'array', items: { type: 'string' }, examples: [['a'], ['b']] },
  Object: { type: 'object', properties: { a: { type: 'integer' } }, examples: [{ a: 1 }, { a: 2 }] },
  Union: { oneOf: [{ type: 'string' }, { type: 'integer' }], examples: ['x', 1] },
  Unknown: { description: 'Any value.', examples: [1, 'one', null] },
  NullableString: { type: ['string', 'null'], examples: ['a', null] },
  Both: { type: 'string', example: 'z', examples: ['a', 'b'] },
  NotArray: { type: 'string', examples: 'a' },
  Empty: { type: 'string', examples: [] },
  AllOfBoth: { allOf: [{ type: 'string', examples: ['a1', 'a2'] }, { examples: ['b1'] }] },
  AllOfFirst: { allOf: [{ type: 'string', examples: ['a1', 'a2'] }, { minLength: 1 }] },
  Plain: { type: 'string' },
  Site: {
    type: 'object',
    properties: {
      bare: { $ref: '#/components/schemas/Plain', examples: ['r1', 'r2'] },
      wrapped: { allOf: [{ $ref: '#/components/schemas/Plain' }], examples: ['w1'] }
    }
  }
}

const toDocument = (openapi: string, components: Record<string, unknown>) =>
  ({
    openapi,
    info: { title: 'Schema examples', version: '1' },
    paths: {},
    components: { schemas: components }
  }) as unknown as OpenAPIV3.Document

const parseDocument = (openapi: string, components: Record<string, unknown> = schemas) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocument(openapi, components) },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))
  const parsedSchemas = parsed.type === 'oas' ? parsed.value.components?.schemas ?? {} : {}

  const get = (name: string): OasSchema | OasRef<'schema'> => {
    const schema = parsedSchemas[name as RefName]
    assert(schema !== undefined, `${name} did not parse`)

    return schema
  }

  const issuesAt = (name: string, type: string) =>
    context.issues.filter(issue => issue.type === type && issue.location.includes(name))

  return { get, issuesAt }
}

/** The `example` and `examples` of a schema that is not a reference. */
const toExampleFields = (schema: OasSchema | OasRef<'schema'>) => {
  assert(!schema.isRef(), 'expected a schema, got a reference')

  return { type: schema.type, example: schema.example, examples: schema.examples }
}

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi}: a schema keeps every entry of examples, and example is the first`, () => {
    const { get, issuesAt } = parseDocument(openapi)

    assertEquals(toExampleFields(get('String')), {
      type: 'string',
      example: new Present('a'),
      examples: new Present(['a', 'b', 'c'])
    })
    assertEquals(issuesAt('String', 'UNEXPECTED_PROPERTY'), [])
  })

  Deno.test(`${openapi}: every schema type keeps examples`, () => {
    const { get } = parseDocument(openapi)

    assertEquals(toExampleFields(get('Number')), { type: 'number', example: new Present(1.5), examples: new Present([1.5, 2]) })
    assertEquals(toExampleFields(get('Integer')), { type: 'integer', example: new Present(1), examples: new Present([1, 2]) })
    assertEquals(toExampleFields(get('Boolean')), { type: 'boolean', example: new Present(true), examples: new Present([true, false]) })
    assertEquals(toExampleFields(get('Array')), { type: 'array', example: new Present(['a']), examples: new Present([['a'], ['b']]) })
    assertEquals(toExampleFields(get('Object')), {
      type: 'object',
      example: new Present({ a: 1 }),
      examples: new Present([{ a: 1 }, { a: 2 }])
    })
    assertEquals(toExampleFields(get('Union')), { type: 'union', example: new Present('x'), examples: new Present(['x', 1]) })
    assertEquals(toExampleFields(get('Unknown')), { type: 'unknown', example: new Present(1), examples: new Present([1, 'one', null]) })
  })

  Deno.test(`${openapi}: a nullable type array keeps a null entry of examples`, () => {
    const { get } = parseDocument(openapi)
    const schema = get('NullableString')

    assert(schema.type === 'string')
    assertEquals(schema.nullable, true)
    assertEquals(schema.examples, new Present(['a', null]))
  })

  Deno.test(`${openapi}: example and examples together keep both, with no unexpected property`, () => {
    const { get, issuesAt } = parseDocument(openapi)

    assertEquals(toExampleFields(get('Both')), { type: 'string', example: new Present('z'), examples: new Present(['a', 'b']) })
    assertEquals(issuesAt('Both', 'UNEXPECTED_PROPERTY'), [])
  })

  Deno.test(`${openapi}: examples that is not an array is a warning and keeps nothing`, () => {
    const { get, issuesAt } = parseDocument(openapi)

    assertEquals(toExampleFields(get('NotArray')), { type: 'string', example: nothing, examples: nothing })
    assertEquals(issuesAt('NotArray', 'INVALID_EXAMPLE').length, 1)
  })

  Deno.test(`${openapi}: an empty examples array is nothing, with no warning`, () => {
    const { get, issuesAt } = parseDocument(openapi)

    assertEquals(toExampleFields(get('Empty')), { type: 'string', example: nothing, examples: nothing })
    assertEquals(issuesAt('Empty', 'INVALID_EXAMPLE'), [])
    assertEquals(issuesAt('Empty', 'UNEXPECTED_PROPERTY'), [])
  })

  Deno.test(`${openapi}: an allOf takes examples as it takes example`, () => {
    const { get } = parseDocument(openapi)

    // A member that only annotates gives its examples to the merged schema.
    assertEquals(toExampleFields(get('AllOfBoth')), { type: 'string', example: new Present('b1'), examples: new Present(['b1']) })
    // Two members that each limit the values make a new schema, with the examples of neither (#707).
    assertEquals(toExampleFields(get('AllOfFirst')), { type: 'string', example: nothing, examples: nothing })
  })

  Deno.test(`${openapi}: examples next to a $ref ride the reference and apply when it resolves`, () => {
    const { get, issuesAt } = parseDocument(openapi)
    const site = get('Site')

    assert(site.type === 'object')

    const { bare, wrapped } = site.properties

    assert(bare !== undefined && bare.isRef())
    assertEquals(bare.examples, new Present(['r1', 'r2']))
    assertEquals(bare.resolve().examples, new Present(['r1', 'r2']))

    assert(wrapped !== undefined && wrapped.isRef())
    assertEquals(wrapped.resolve().examples, new Present(['w1']))
    // The target keeps its own: nothing.
    assertEquals(bare.resolveOnce().examples, nothing)
    assertEquals(issuesAt('Site', 'UNEXPECTED_PROPERTY'), [])
  })

  Deno.test(`${openapi}: a kept intersection takes examples with the null example of a nullable member`, () => {
    const { get, issuesAt } = parseDocument(openapi, {
      Node: {
        allOf: [
          { $ref: '#/components/schemas/Base' },
          {
            type: ['object', 'null'],
            properties: { child: { $ref: '#/components/schemas/Node' } },
            examples: [null, { child: null }]
          }
        ]
      },
      Base: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } }
    })
    const node = get('Node')

    assert(node.type === 'intersection')
    assertEquals(node.example, new Present(null))
    assertEquals(node.examples, new Present([null, { child: null }]))
    assertEquals(issuesAt('Node', 'INVALID_EXAMPLE'), [])
  })

  Deno.test(`${openapi}: a one-member allOf takes example and examples both from one schema, and those beside the allOf win`, () => {
    const { get } = parseDocument(openapi, {
      One: { allOf: [{ type: 'string', examples: ['m1', 'm2'] }], examples: ['w1', 'w2'] },
      OneExample: { allOf: [{ type: 'string', examples: ['m1', 'm2'] }], example: 'w' },
      Member: { allOf: [{ type: 'string', examples: ['m1', 'm2'] }], description: 'Only a description.' }
    })

    // The examples beside the `allOf` are those of the schema, as beside an `allOf` of two or more (#711).
    assertEquals(toExampleFields(get('One')), { type: 'string', example: new Present('w1'), examples: new Present(['w1', 'w2']) })
    assertEquals(toExampleFields(get('OneExample')), { type: 'string', example: new Present('w'), examples: nothing })
    assertEquals(toExampleFields(get('Member')), { type: 'string', example: new Present('m1'), examples: new Present(['m1', 'm2']) })
  })

  Deno.test(`${openapi}: a one-member allOf keeps the wrapper's tighter bound next to the member's exclusive one`, () => {
    const { get } = parseDocument(openapi, {
      Min: { allOf: [{ type: 'integer', exclusiveMinimum: 3 }], minimum: 5 },
      Max: { allOf: [{ type: 'integer', exclusiveMaximum: 100 }], maximum: 10 }
    })

    const min = toJsonSchema(get('Min'))
    const max = toJsonSchema(get('Max'))
    assert(!('$ref' in min) && !('$ref' in max))

    assertEquals([min.minimum, min.exclusiveMinimum], [5, undefined])
    assertEquals([max.maximum, max.exclusiveMaximum], [10, undefined])
  })

  Deno.test(`${openapi}: an empty examples array in a later allOf member keeps the entries of an earlier one`, () => {
    const { get } = parseDocument(openapi, {
      S: { type: 'string', examples: ['a', 'b'] },
      Merged: { allOf: [{ $ref: '#/components/schemas/S' }, { description: 'd', examples: [] }] },
      MergedWithExample: { allOf: [{ $ref: '#/components/schemas/S' }, { description: 'd', example: 'e', examples: [] }] }
    })

    assertEquals(toExampleFields(get('Merged')), { type: 'string', example: new Present('a'), examples: new Present(['a', 'b']) })
    // `example` and `examples` are read as one (#707): the `example` of the later member replaces both of the earlier one.
    assertEquals(toExampleFields(get('MergedWithExample')), { type: 'string', example: new Present('e'), examples: nothing })
  })

  Deno.test(`${openapi}: a parse-then-print round trip keeps every entry of examples`, () => {
    const first = parseDocument(openapi).get('String')
    const printed = toJsonSchema(first)

    assert('examples' in printed)
    assertEquals(printed.examples, ['a', 'b', 'c'])

    const second = parseDocument(openapi, { String: printed }).get('String')

    assertEquals(toJsonSchema(second), printed)
  })
}

const createTestContext = (): ParseContextType =>
  ({
    trace<T>(_token: string | string[], fn: () => T): T {
      return fn()
    },
    logSkippedFields(): void {},
    logIssue(): void {},
    logIssueNoKey(): void {},
    extractSchema: leaveAtPosition,
    toStringFormat: keepFormat,
    registerOasRef(): void {},
    documentObject: {},
    withStackTrail<T>(_stackTrail: unknown, fn: () => T): T {
      return fn()
    }
  }) as unknown as ParseContextType

for (const [openapi, toIntersection] of [['3.1.0', toIntersectionV31], ['3.2.0', toIntersectionV32]] as const) {
  Deno.test(`${openapi}: an intersection keeps its own examples`, () => {
    const value: OpenAPIV3.SchemaObject & { examples?: unknown } = { examples: ['a', 'b'] }
    const intersection = toIntersection({
      value,
      members: [{ type: 'string' }, { type: 'string', minLength: 1 }],
      stackTrail: new StackTrail(['TEST']),
      context: createTestContext()
    })

    assertEquals(intersection.examples, new Present(['a', 'b']))
  })
}

Deno.test('3.0.3: examples on a schema is still an unexpected property', () => {
  const { get, issuesAt } = parseDocument('3.0.3', { String: { type: 'string', examples: ['a', 'b'] } })

  assertEquals(toExampleFields(get('String')), { type: 'string', example: nothing, examples: nothing })
  assertEquals(issuesAt('String', 'UNEXPECTED_PROPERTY').length, 1)
})

Deno.test('a reference copied with what another site adds takes that site\'s examples', () => {
  const merge = (base: SiblingFields, over: SiblingFields) => mergeSiblingKeywords(toSiblings(base), toSiblings(over))

  assertEquals(merge({ examples: new Present(['a']) }, { examples: new Present(['b']) }).examples, new Present(['b']))
  assertEquals(merge({ examples: new Present(['a']) }, {}).examples, new Present(['a']))

  // `example` and `examples` are read as one (#711): the site that has either one gives both.
  const both = { example: new Present('a'), examples: new Present(['a', 'a2']) }
  const toBoth = (over: SiblingFields) => {
    const { example, examples } = merge(both, over)

    return { example, examples }
  }

  assertEquals(toBoth({ example: new Present('b') }), { example: new Present('b'), examples: nothing })
  assertEquals(toBoth({ description: new Present('Only a description.') }), both)
  // The merged keywords are as written. Whether `minLength` limits the values depends on the type of the
  // target, so `resolve()` decides which examples the copy has.
  assertEquals(toBoth({ minLength: new Present(1) }), both)
})

Deno.test('an intersection wrapper keeps examples beside its allOf, as it keeps example', () => {
  const schema: OpenAPIV3.SchemaObject & { examples?: unknown } = { type: 'string', example: 'a', examples: ['a', 'b'] }

  assertEquals<unknown>(splitOwnKeywords(schema).own, { example: 'a', examples: ['a', 'b'] })
})
