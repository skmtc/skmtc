/**
 * The examples of an `allOf` of two or more members (#707). These tests are
 * the specification of the rule:
 *
 * - `example` and `examples` come only from the schema that has the `allOf`.
 * - A member enters the merge without its examples, so they change nothing
 *   in the result: not its example, and not which `$ref` stays a `$ref`.
 * - A schema inside a member (a property, an item) is not a member. It keeps
 *   its examples, and the later member wins.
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

type Parsed = OasSchema | OasRef<'schema'>

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const toObject = (property: string, keywords: Record<string, unknown> = {}) => ({
  type: 'object',
  required: [property],
  properties: { [property]: { type: 'string' } },
  ...keywords
})

const parseSchema = (openapi: string, schemas: Record<string, unknown>, name = 'D'): Parsed => {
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

  return schema
}

/** The type and the examples of a schema, as the tests compare them. */
type Examples = {
  type: string
  example: unknown
  examples: unknown
}

const toExamples = (schema: Parsed): Examples => {
  assert(!schema.isRef(), 'expected a schema, got a reference')

  return { type: schema.type, example: schema.example, examples: schema.examples }
}

/** The examples of each member of a union. An inline member can be a reference to an extracted schema. */
const toMembers = (schema: Parsed) => {
  assert(schema.type === 'union')

  return schema.members.map(member => toExamples(member.resolve()))
}

/** The component that each member of a union refers to, or `inline` for a member that the merge made. */
const toMemberNames = (schema: Parsed) => {
  assert(schema.type === 'union')

  return schema.members.map(member => (member.isRef() && !member.$ref.includes('_') ? member.$ref.split('/').at(-1) : 'inline'))
}

const toProperty = (schema: Parsed, name: string) => {
  assert(schema.type === 'object')

  const property = schema.properties[name]

  assert(property !== undefined && property.type !== 'custom', `no property ${name}`)

  return property.resolve()
}

const toProperties = (schema: Parsed) => {
  assert(schema.type === 'object')

  return schema.properties
}

const toCollated = (schema: Parsed) => collateExamples({ objectSchema: schema.resolve(), depth: 0 })

const none: Examples = { type: 'object', example: nothing, examples: nothing }

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  // The trap: `B`'s example has no `breed`, so it is not a valid `D`.
  Deno.test(`${openapi}: a merged object has no example from a member, in any place of the allOf`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const breed = toObject('breed')

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), breed] } })), none)
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [breed, ref('B')] } })), none)
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [toObject('id', { example: { id: '1' } }), breed] } })), none)
    // `B` itself is not changed.
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), breed] } }, 'B')).example, new Present({ id: '1' }))
  })

  // The trap: keywords before the `allOf` merge first, so an example written there lost to a member's.
  Deno.test(`${openapi}: a merged object keeps the example beside the allOf, written before or after it`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const allOf = [ref('B'), toObject('name', { example: { name: 'n' } })]
    const example = { id: '2', name: 'z' }

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf, example } })).example, new Present(example))
    assertEquals(toExamples(parseSchema(openapi, { B, D: { example, allOf } })).example, new Present(example))
  })

  Deno.test(`${openapi}: the example of a member with its own allOf stays on that member`, () => {
    const schemas = {
      Base: toObject('id'),
      Inner: { allOf: [ref('Base'), toObject('name')], example: { id: '1', name: 'n' } },
      One: { allOf: [ref('Wrapped')], description: 'One.' },
      Wrapped: toObject('id', { example: { id: '1' } })
    }

    assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf: [ref('Inner'), toObject('breed')] } })), none)
    // A member that is an `allOf` of one is still a member of `D`.
    assertEquals(toExamples(parseSchema(openapi, { ...schemas, D: { allOf: [ref('One'), toObject('breed')] } })), none)
    assertEquals(toExamples(parseSchema(openapi, schemas, 'Inner')).example, new Present({ id: '1', name: 'n' }))
  })

  Deno.test(`${openapi}: a property that two members declare keeps its example, and the later member wins`, () => {
    const Text = { type: 'string', example: 'from Text' }
    const toMember = (p: unknown) => ({ type: 'object', properties: { p } })
    const toP = (first: unknown, second: unknown) =>
      toExamples(toProperty(parseSchema(openapi, { Text, D: { allOf: [toMember(first), toMember(second)] } }), 'p')).example

    assertEquals(toP({ type: 'string', example: 'first' }, { type: 'string', example: 'second' }), new Present('second'))
    assertEquals(toP({ type: 'string', example: 'first' }, { description: 'Only a description.' }), new Present('first'))
    // The target of a `$ref` is read into the property, with its example.
    assertEquals(toP(ref('Text'), { description: 'Only a description.' }), new Present('from Text'))
  })

  Deno.test(`${openapi}: the items and the additionalProperties of two members keep their examples`, () => {
    const toArray = (items: unknown) => ({ type: 'array', items })
    const array = parseSchema(openapi, {
      D: { allOf: [toArray({ type: 'string', example: 'first' }), toArray({ type: 'string', minLength: 1 })] }
    })
    const toMap = (additionalProperties: unknown) => ({ type: 'object', additionalProperties })
    const map = parseSchema(openapi, {
      D: { allOf: [toMap({ type: 'string', example: 'first' }), toMap({ type: 'string', minLength: 1 })] }
    })

    assert(array.type === 'array')
    assertEquals(toExamples(array.items.resolve()).example, new Present('first'))
    assert(map.type === 'object' && typeof map.additionalProperties === 'object')
    assertEquals(toExamples(map.additionalProperties.resolve()).example, new Present('first'))
  })

  // The trap: a property keeps its examples, but the members of the property's own `allOf` do not.
  Deno.test(`${openapi}: the rule applies again to the allOf of a property`, () => {
    const A = toObject('a', { example: { a: 'a' } })
    const toMember = (p: unknown) => ({ type: 'object', properties: { p } })
    const D = { allOf: [toMember({ allOf: [ref('A'), toObject('x')] }), toMember({ description: 'Only a description.' })] }

    assertEquals(toExamples(toProperty(parseSchema(openapi, { A, D }), 'p')), none)
  })

  for (const group of ['oneOf', 'anyOf']) {
    const schemas = {
      Base: toObject('id', { example: { id: 'base' } }),
      Card: toObject('card', { example: { card: 'c' } }),
      Bank: toObject('bank')
    }
    const example = { id: '1', card: 'own' }

    Deno.test(`${openapi}: the union of an allOf with a ${group} keeps the example beside the allOf, and its members have none`, () => {
      const allOf = [ref('Base'), { [group]: [ref('Card'), ref('Bank')], example: { card: 'of the group' } }]

      for (const D of [{ allOf, example }, { example, allOf }]) {
        const union = parseSchema(openapi, { ...schemas, D })

        assertEquals(toExamples(union), { type: 'union', example: new Present(example), examples: nothing })
        // Each member is `Base` merged with `Card` or `Bank`: a new schema, with the example of neither.
        assertEquals(toMemberNames(union), ['inline', 'inline'])
        assertEquals(toMembers(union), [none, none])
        assertEquals(toCollated(union), example)
      }

      const bare = parseSchema(openapi, { ...schemas, D: { allOf } })

      assertEquals(toExamples(bare), { type: 'union', example: nothing, examples: nothing })
      assertEquals(toMembers(bare), [none, none])
    })

    // The trap: a member's example made the merge differ from the `$ref` target,
    // so the union got a copy of the component, and a generator wrote the type twice.
    Deno.test(`${openapi}: an example in the allOf does not turn a $ref member of the ${group} into a copy`, () => {
      const refs = { [group]: [ref('Card'), ref('Bank')] }
      const toUnion = (D: unknown) => parseSchema(openapi, { ...schemas, D })

      const beside = toUnion({ allOf: [{ type: 'object' }, refs], example })
      assertEquals(toMemberNames(beside), ['Card', 'Bank'])
      assertEquals(toExamples(beside).example, new Present(example))

      const inMember = toUnion({ allOf: [refs, { example: { card: 'of a member' } }] })
      assertEquals(toMemberNames(inMember), ['Card', 'Bank'])
      assertEquals(toExamples(inMember).example, nothing)
      // A member that stays a `$ref` has the example of its target.
      assertEquals(toCollated(inMember), { card: 'c' })

      const inTyped = toUnion({ allOf: [{ type: 'object', example: { card: 'of a member' } }, refs] })
      assertEquals(toMemberNames(inTyped), ['Card', 'Bank'])
    })

    Deno.test(`${openapi}: a ${group} with no allOf keeps the examples of its members`, () => {
      const D = { [group]: [schemas.Card, schemas.Bank], type: 'object' }

      assertEquals(toMembers(parseSchema(openapi, { D })), [{ ...none, example: new Present({ card: 'c' }) }, none])
    })
  }

  Deno.test(`${openapi}: an allOf of one member takes the example of the member`, () => {
    const member = toObject('id', { example: { id: '1' } })
    const One = { allOf: [member], description: 'One.' }

    assertEquals(toExamples(parseSchema(openapi, { D: One })).example, new Present({ id: '1' }))
    // Also where the merge reads it, as a member of a union.
    assertEquals(toMembers(parseSchema(openapi, { D: { oneOf: [One, toObject('name')] } })), [
      { ...none, example: new Present({ id: '1' }) },
      none
    ])
  })

  Deno.test(`${openapi}: an intersection has the example beside its allOf, and its merged member has none`, () => {
    // `Node` leads back to `D`, so the merge keeps its `$ref`.
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') }, example: { id: 'node' } })
    const A = toObject('a', { example: { a: 'a' } })
    const toParts = (D: unknown) => {
      const schema = parseSchema(openapi, { Node, A, D })

      assert(schema.type === 'intersection')

      return {
        own: schema.example,
        members: schema.members.map(member => (member.isRef() ? member.$ref.split('/').at(-1) : member.example)),
        collated: toCollated(schema)
      }
    }

    // `A` is read into the intersection as a member, so it has no example there.
    // `Node` stays a `$ref`, and `collateExamples` still reads the example of its target.
    assertEquals(toParts({ allOf: [ref('Node'), ref('A')] }), { own: nothing, members: ['Node', nothing], collated: { id: 'node' } })
    assertEquals(toParts({ allOf: [ref('Node'), ref('A'), toObject('b', { example: { b: 'b' } })] }).members, ['Node', nothing])
    assertEquals(toParts({ allOf: [ref('Node'), ref('A')], example: { id: 'own', a: 'own' } }), {
      own: new Present({ id: 'own', a: 'own' }),
      members: ['Node', nothing],
      collated: { id: 'own', a: 'own' }
    })
  })

  // The trap: `A` joins the kept `$ref` with no merge of two schemas. The parse of the union member reads it as a member.
  Deno.test(`${openapi}: a union member that is an intersection has no example on its merged member`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const A = toObject('a', { example: { a: 'a' } })
    const union = parseSchema(openapi, {
      Node,
      A,
      Bank: toObject('bank'),
      D: { allOf: [{ oneOf: [ref('Node'), ref('Bank')] }, { oneOf: [ref('A')] }] }
    })

    assert(union.type === 'union')

    const [first] = union.members.map(member => member.resolve())

    assert(first?.type === 'intersection')
    assertEquals(
      first.members.map(member => (member.isRef() ? member.$ref.split('/').at(-1) : [Object.keys(toProperties(member)), member.example])),
      ['Node', [['a'], nothing]]
    )
  })
}

for (const openapi of ['3.1.0', '3.2.0']) {
  // The trap: a reader that takes `examples` before `example` showed `B`'s example for `D`.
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

  Deno.test(`${openapi}: the union of an allOf keeps the examples beside the allOf, and its members have none`, () => {
    const schemas = {
      Base: toObject('id', { examples: [{ id: 'base' }] }),
      Card: toObject('card', { examples: [{ card: 'c' }] }),
      Bank: toObject('bank')
    }
    const examples = [{ id: '1', card: 'x' }, { id: '2', bank: 'y' }]
    const union = parseSchema(openapi, { ...schemas, D: { allOf: [ref('Base'), { oneOf: [ref('Card'), ref('Bank')] }], examples } })

    assertEquals(toExamples(union), { type: 'union', example: new Present(examples[0]), examples: new Present(examples) })
    assertEquals(toMembers(union), [none, none])
  })

  // The trap: `nullable` moves from the member to the intersection, and the member's `null` example went with it.
  Deno.test(`${openapi}: an intersection takes nullable, and no example, from a nullable member`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const member = { type: ['object', 'null'], properties: { a: { type: 'string' } }, examples: [null, { a: '1' }] }
    const toParts = (D: unknown) => {
      const schema = parseSchema(openapi, { Node, D })

      assert(schema.type === 'intersection')

      return {
        nullable: schema.nullable,
        own: schema.examples,
        members: schema.members.flatMap(each => (each.isRef() ? [] : [[each.nullable, each.examples]]))
      }
    }

    assertEquals(toParts({ allOf: [ref('Node'), member] }), { nullable: true, own: nothing, members: [[undefined, nothing]] })
    // The intersection is nullable, so `null` beside the `allOf` is a valid example of it.
    assertEquals(toParts({ allOf: [ref('Node'), member], examples: [null, { a: '2' }] }), {
      nullable: true,
      own: new Present([null, { a: '2' }]),
      members: [[undefined, nothing]]
    })
  })
}
