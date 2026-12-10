/**
 * In an `allOf` merge, `example` and `examples` come only from the schema
 * that holds the `allOf`, never from its members (#707).
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { collateExamples } from '@/helpers/collateExamples.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { RefName } from '@/types/RefName.ts'

type Schemas = Record<string, unknown>

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const toObject = (property: string, keywords: Record<string, unknown> = {}) => ({
  type: 'object',
  required: [property],
  properties: { [property]: { type: 'string' } },
  ...keywords
})

const parseSchema = (openapi: string, schemas: Schemas, name = 'D'): OasSchema | OasRef<'schema'> =>
  parseWithIssues(openapi, schemas, name).schema

const parseWithIssues = (openapi: string, schemas: Schemas, name = 'D') => {
  const document = {
    openapi,
    info: { title: 'allOf examples', version: '1' },
    paths: {},
    components: { schemas }
  } as unknown as OpenAPIV3.Document
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))
  const schema = parsed.type === 'oas' ? parsed.value.components?.schemas?.[name as RefName] : undefined

  assert(schema !== undefined, `${name} did not parse`)

  const issues: string[] = context.issues.filter(({ location }) => location.includes(`:${name}`)).map(({ type }) => type)

  return { schema, issues }
}

type Examples = { type: string; example: unknown; examples: unknown }

const toExamples = (schema: OasSchema | OasRef<'schema'>): Examples => {
  assert(!schema.isRef(), 'expected a schema, got a reference')

  return { type: schema.type, example: schema.example, examples: schema.examples }
}

/** The examples of each member of a union. An inline member can be a reference to an extracted schema. */
const toMembers = (schema: OasSchema | OasRef<'schema'>) => {
  assert(schema.type === 'union')

  return schema.members.map(member => toExamples(member.resolve()))
}

const toMemberRefs = (schema: OasSchema | OasRef<'schema'>) => {
  assert(schema.type === 'union')

  return schema.members.map(member => (member.isRef() ? member.$ref : undefined))
}

const none = { type: 'object', example: nothing, examples: nothing }

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi}: a merged object has no example from a member`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const breed = toObject('breed')

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), breed] } })), none)
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [breed, ref('B')] } })), none)
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), { deprecated: true }] } })), none)
    // `B`, parsed on its own, keeps its example.
    assertEquals(toExamples(parseSchema(openapi, { B }, 'B')).example, new Present({ id: '1' }))
  })

  Deno.test(`${openapi}: a merged object keeps its own example, before or after the allOf`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const allOf = [ref('B'), toObject('name', { example: { name: 'n' } })]
    const example = { id: '2', name: 'z' }

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf, example } })).example, new Present(example))
    assertEquals(toExamples(parseSchema(openapi, { B, D: { example, allOf } })).example, new Present(example))
  })

  Deno.test(`${openapi}: the example of a member that holds an allOf stays on that member`, () => {
    const schemas = {
      Base: toObject('id'),
      Inner: { allOf: [ref('Base'), toObject('name')], example: { id: '1', name: 'n' } },
      One: { allOf: [ref('Wrapped')], description: 'One.' },
      Wrapped: toObject('id', { example: { id: '1' } })
    }

    assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf: [ref('Inner'), toObject('breed')] } })), none)
    assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf: [ref('One'), toObject('breed')] } })), none)
    assertEquals(toExamples(parseSchema(openapi, schemas, 'Inner')).example, new Present({ id: '1', name: 'n' }))
  })

  for (const group of ['oneOf', 'anyOf']) {
    const schemas = {
      Base: toObject('id', { example: { id: 'base' } }),
      Card: toObject('card', { example: { card: 'c' } }),
      Bank: toObject('bank')
    }
    const example = { id: '1', card: 'own' }

    Deno.test(`${openapi}: the union of an allOf with a ${group} keeps its own example, and its members have none`, () => {
      const allOf = [ref('Base'), { [group]: [ref('Card'), ref('Bank')], example: { card: 'union' } }]

      for (const D of [{ allOf, example }, { example, allOf }]) {
        const union = parseSchema(openapi, { ...schemas, D })

        assertEquals(toExamples(union), { type: 'union', example: new Present(example), examples: nothing })
        assertEquals(toMembers(union), [none, none])
        assertEquals(collateExamples({ objectSchema: union, depth: 0 }), example)
      }

      const bare = parseSchema(openapi, { ...schemas, D: { allOf } })

      assertEquals(toExamples(bare), { type: 'union', example: nothing, examples: nothing })
      assertEquals(toMembers(bare), [none, none])
    })

    Deno.test(`${openapi}: an own example does not change a $ref member of the ${group}`, () => {
      const D = { allOf: [{ type: 'object' }, { [group]: [ref('Card'), ref('Bank')] }], example }
      const union = parseSchema(openapi, { ...schemas, D })

      assertEquals(toExamples(union).example, new Present(example))
      assertEquals(toMemberRefs(union), ['#/components/schemas/Card', '#/components/schemas/Bank'])
    })

    Deno.test(`${openapi}: the example of an allOf member does not change a $ref member of the ${group}`, () => {
      const union = { [group]: [ref('Card'), ref('Bank')] }

      for (const allOf of [[union, { example: { card: 'E' } }], [{ type: 'object', example: { z: 1 } }, union]]) {
        const schema = parseSchema(openapi, { ...schemas, D: { allOf } })

        assertEquals(toMemberRefs(schema), ['#/components/schemas/Card', '#/components/schemas/Bank'])
        assertEquals(collateExamples({ objectSchema: schema, depth: 0 }), { card: 'c' })
      }
    })

    Deno.test(`${openapi}: an own example wins over the one member of the ${group}`, () => {
      const allOf = [ref('Base'), { [group]: [schemas.Card] }]

      assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf, example } })).example, new Present(example))
      assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf } })), none)
    })

    Deno.test(`${openapi}: a ${group} with no allOf keeps the examples of its members`, () => {
      const D = { [group]: [schemas.Card, schemas.Bank], type: 'object' }

      assertEquals(toMembers(parseSchema(openapi, { D })), [{ ...none, example: new Present({ card: 'c' }) }, none])
    })
  }

  Deno.test(`${openapi}: a one-member allOf takes the example of the member`, () => {
    const member = toObject('id', { example: { id: '1' } })
    const One = { allOf: [member], description: 'One.' }

    assertEquals(toExamples(parseSchema(openapi, { D: One })).example, new Present({ id: '1' }))
    assertEquals(toMembers(parseSchema(openapi, { D: { oneOf: [One, toObject('name')] } })), [
      { ...none, example: new Present({ id: '1' }) },
      none
    ])
  })

  Deno.test(`${openapi}: a property of a merged object keeps its example`, () => {
    const toProperty = (example: string) => ({ type: 'object', properties: { p: { type: 'string', example } } })
    const schema = parseSchema(openapi, { D: { allOf: [toProperty('first'), toProperty('second')] } })

    assert(schema.type === 'object')
    assertEquals(collateExamples({ objectSchema: schema, depth: 0 }), { p: 'second' })
  })

  Deno.test(`${openapi}: an intersection has only its own example`, () => {
    // `Node` leads back to `D`, so the merge keeps its `$ref`.
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const A = toObject('a', { example: { a: 'a' } })
    const toParts = (D: unknown) => {
      const schema = parseSchema(openapi, { Node, A, D })
      assert(schema.type === 'intersection')

      return { own: schema.example, members: schema.members.flatMap(member => (member.isRef() ? [] : [member.example])) }
    }

    // One other member: it is not merged, so its example is still its own.
    assertEquals(toParts({ allOf: [ref('Node'), ref('A')] }), { own: nothing, members: [new Present({ a: 'a' })] })
    assertEquals(toParts({ allOf: [ref('Node'), ref('A'), toObject('b')] }), { own: nothing, members: [nothing] })
    // The example of an inner intersection stays on it.
    assertEquals(toParts({ allOf: [{ allOf: [ref('Node'), toObject('a')], example: { a: 'inner' } }, toObject('b')] }), {
      own: nothing,
      members: [nothing]
    })
    // `nullable` moves to the intersection, so it does not change the member.
    assertEquals(toParts({ allOf: [ref('Node'), ref('A')], nullable: true }).members, [new Present({ a: 'a' })])
  })

  Deno.test(`${openapi}: an intersection keeps the examples of a join outside its allOf`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const A = toObject('a', { example: { a: 'a' } })
    const inner = { allOf: [ref('Node'), ref('A')] }
    const collate = (D: unknown) =>
      collateExamples({ objectSchema: parseSchema(openapi, { Node, A, Bank: toObject('bank'), D }), depth: 0 })

    const later = { type: 'object', example: { b: 'later' } }
    const toProperty = (p: unknown) => ({ type: 'object', properties: { p } })
    const toItems = (items: unknown) => ({ type: 'array', items })

    // The same property, or the items, of two members: the later member wins.
    assertEquals(collate({ allOf: [toProperty(inner), toProperty(later)] }), { p: { b: 'later' } })
    assertEquals(collate({ allOf: [toProperty(inner), toProperty({ description: 'x' })] }), { p: { a: 'a' } })
    assertEquals(collate({ allOf: [toItems(inner), toItems(later)] }), [{ b: 'later' }])
    // A keyword beside a `oneOf`.
    assertEquals(collate({ type: 'object', oneOf: [inner, ref('Bank')] }), { a: 'a' })

    const toAdditional = (additionalProperties: unknown) => ({ type: 'object', additionalProperties })
    const map = parseSchema(openapi, { Node, A, D: { allOf: [toAdditional(inner), toAdditional(later)] } })
    assert(map.type === 'object' && typeof map.additionalProperties === 'object')
    assertEquals(collateExamples({ objectSchema: map.additionalProperties, depth: 0 }), { b: 'later' })
  })

  Deno.test(`${openapi}: a member's example still shows the type of a merged schema with no type`, () => {
    const X = { description: 'd', example: 'abc' }
    const Flag = { description: 'd', example: true }
    const toResult = (D: unknown) => {
      const { schema, issues } = parseWithIssues(openapi, { X, Flag, D })

      return { ...toExamples(schema), issues }
    }
    const text = { type: 'string', example: nothing, examples: nothing, issues: ['MISSING_STRING_TYPE'] }

    assertEquals(toResult({ allOf: [ref('X'), { description: 'y' }] }), text)
    assertEquals(toResult({ allOf: [ref('X'), { deprecated: true }] }), text)
    assertEquals(toResult({ allOf: [{ allOf: [ref('X'), { title: 't' }] }, { description: 'y' }] }), text)
    assertEquals(toResult({ allOf: [ref('Flag'), { description: 'y' }] }), {
      ...text,
      type: 'boolean',
      issues: ['MISSING_BOOLEAN_TYPE']
    })
    // The last example shows the type, and the schema's own comes before those of its members.
    assertEquals(toResult({ allOf: [ref('X'), ref('Flag')] }).type, 'boolean')
    assertEquals(toResult({ allOf: [ref('X'), { description: 'y' }], example: true }).type, 'boolean')
    // A type, also of a member around an inner `allOf`, needs no guess.
    assertEquals(toResult({ allOf: [{ allOf: [ref('X'), { title: 't' }] }, { type: 'integer' }] }), {
      ...text,
      type: 'integer',
      issues: []
    })

    const union = parseSchema(openapi, { X, D: { allOf: [{ description: 'y' }, { oneOf: [ref('X'), { type: 'integer' }] }] } })
    assertEquals(toMembers(union).map(({ type }) => type), ['string', 'integer'])
  })

  Deno.test(`${openapi}: a union member that is an intersection has no example on its merged part`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const A = toObject('a', { example: { a: 'a' } })
    const toMergedPart = (D: unknown) => {
      const union = parseSchema(openapi, { Node, A, Bank: toObject('bank'), D })
      assert(union.type === 'union')

      const member = union.members[0]?.resolve()
      assert(member?.type === 'intersection')

      const part = member.members.find(each => !each.isRef())
      assert(part?.type === 'object')

      return { properties: Object.keys(part.properties), example: part.example }
    }

    // The two members merge before the union, and in the union member.
    assertEquals(toMergedPart({ allOf: [ref('A'), toObject('x'), { oneOf: [ref('Node'), ref('Bank')] }] }), {
      properties: ['a', 'x'],
      example: nothing
    })
    assertEquals(toMergedPart({ allOf: [toObject('x'), { oneOf: [{ allOf: [ref('Node'), ref('A')] }, ref('Bank')] }] }), {
      properties: ['x', 'a'],
      example: nothing
    })
  })
}

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi}: a merged object has no examples from a member beside its own example`, () => {
    const B = toObject('id', { examples: [{ id: '1' }] })
    const example = { id: '2', name: 'z' }

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), toObject('name')], example } })), {
      type: 'object',
      example: new Present(example),
      examples: nothing
    })
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), toObject('name')] } })), none)
  })

  Deno.test(`${openapi}: own examples win over the example of a member`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const examples = [{ id: '2' }, { id: '3' }]
    const expected = { type: 'object', example: new Present({ id: '2' }), examples: new Present(examples) }

    assertEquals(toExamples(parseSchema(openapi, { B, D: { examples, allOf: [ref('B'), toObject('name')] } })), expected)
    // Keywords beside a `$ref` are an `allOf` that starts with it.
    assertEquals(toExamples(parseSchema(openapi, { B, D: { ...ref('B'), examples, allOf: [toObject('name')] } })), expected)
  })

  Deno.test(`${openapi}: a member of the union of an allOf keeps its place in the document`, () => {
    // The merge takes the `null` member out of the union. The others are still at 1 and 2.
    const D = { allOf: [toObject('id'), { oneOf: [{ type: 'null' }, toObject('card'), toObject('bank')] }] }

    assertEquals(
      toMemberRefs(parseSchema(openapi, { D })).map(each => each?.slice(-2)),
      ['_1', '_2']
    )
  })

  Deno.test(`${openapi}: the union of an allOf keeps its own examples, and its members have none`, () => {
    const schemas = {
      Base: toObject('id', { examples: [{ id: 'base' }] }),
      Card: toObject('card', { examples: [{ card: 'c' }] }),
      Bank: toObject('bank')
    }
    const examples = [{ id: '1', card: 'x' }, { id: '2', bank: 'y' }]
    const D = { allOf: [ref('Base'), { oneOf: [ref('Card'), ref('Bank')] }], examples }
    const union = parseSchema(openapi, { ...schemas, D })

    assertEquals(toExamples(union), { type: 'union', example: new Present(examples[0]), examples: new Present(examples) })
    assertEquals(toMembers(union), [none, none])
  })
}
