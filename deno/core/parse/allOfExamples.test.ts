/**
 * The examples of an `allOf` of two or more members (#707). These tests are
 * the specification of the rule:
 *
 * - An example is an example of the schema it is written on. Two schemas
 *   that each limit the values merge into a new schema, with the examples of
 *   neither.
 * - A schema that only annotates limits nothing. The merge is then the other
 *   schema, with its examples, or with those of the annotations.
 * - The examples beside the `allOf` are those of the result.
 * - The rule holds wherever two schemas merge: for members, and for a
 *   property or an item that two members declare.
 * - A schema that the parse settings keep apart (`parse.intersections`)
 *   merges with nothing, and keeps its examples.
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
import type { SystemSettings } from '@/types/Settings.ts'

type Parsed = OasSchema | OasRef<'schema'>

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const toObject = (property: string, keywords: Record<string, unknown> = {}) => ({
  type: 'object',
  required: [property],
  properties: { [property]: { type: 'string' } },
  ...keywords
})

const parseDocument = (openapi: string, schemas: Record<string, unknown>, system?: SystemSettings) => {
  const document = {
    openapi,
    info: { title: 'allOf examples', version: '1' },
    paths: {},
    components: { schemas }
  } as unknown as OpenAPIV3.Document
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true,
    system
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  return {
    schemas: parsed.type === 'oas' ? (parsed.value.components?.schemas ?? {}) : {},
    issues: context.issues.map(issue => issue.type)
  }
}

const parseSchema = (openapi: string, schemas: Record<string, unknown>, name = 'D'): Parsed => {
  const schema = parseDocument(openapi, schemas).schemas[name as RefName]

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

  // The trap: `allOf: [{ $ref }, { description }]` is the usual way to describe a `$ref`. It changes nothing in `B`.
  Deno.test(`${openapi}: a member keeps its example when the other members only annotate`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const note = { description: 'Only annotations.', deprecated: true, 'x-note': 1 }
    const toExample = (allOf: unknown[]) => toExamples(parseSchema(openapi, { B, D: { allOf } })).example

    assertEquals(toExample([ref('B'), note]), new Present({ id: '1' }))
    assertEquals(toExample([note, ref('B')]), new Present({ id: '1' }))
    assertEquals(toExample([ref('B'), { nullable: true }]), new Present({ id: '1' }))
    assertEquals(toExample([ref('B'), { xml: { name: 'd' } }]), new Present({ id: '1' }))
    // With one more member that limits the values, `D` is not `B`.
    assertEquals(toExample([ref('B'), note, toObject('breed')]), nothing)
    // A `type` that `B` has too adds nothing to `B`.
    assertEquals(toExample([ref('B'), { type: 'object' }]), new Present({ id: '1' }))
    assertEquals(toExample([{ type: 'object' }, ref('B'), note]), new Present({ id: '1' }))
    // A `type` that the other schema does not have limits it. `Keyed` has no `type` of its own.
    const Keyed = { required: ['id'], example: { id: '1' } }
    assertEquals(toExamples(parseSchema(openapi, { Keyed, D: { allOf: [ref('Keyed'), { type: 'object' }] } })).example, nothing)
  })

  // The trap: `allOf: [{ $ref }, { description, example }]` is the usual way to give a `$ref` an example of its own.
  Deno.test(`${openapi}: the example of a member that only annotates is the example of the merged schema`, () => {
    const B = toObject('id', { example: { id: '1' } })
    const example = { id: '2', breed: 'lab' }
    const toExample = (D: unknown) => toExamples(parseSchema(openapi, { B, D })).example

    assertEquals(toExample({ allOf: [ref('B'), { description: 'Here.', example: { id: '2' } }] }), new Present({ id: '2' }))
    assertEquals(toExample({ allOf: [{ description: 'Here.', example: { id: '2' } }, ref('B')] }), new Present({ id: '2' }))
    // After two members that merge, the annotations are those of the new schema.
    assertEquals(toExample({ allOf: [ref('B'), toObject('breed'), { example }] }), new Present(example))
    // The example beside the `allOf` wins.
    assertEquals(toExample({ allOf: [ref('B'), { example }], example: { id: 'own' } }), new Present({ id: 'own' }))
    // A member that limits the values is a schema, and its example is not `D`'s.
    assertEquals(toExample({ allOf: [ref('B'), toObject('breed', { example })] }), nothing)
    // The trap: a member with a `type` is a schema, and `{ id: '2' }` is an example of any object. It adds nothing to `B`, which keeps its own.
    assertEquals(toExample({ allOf: [ref('B'), { type: 'object', example: { id: '2' } }] }), new Present({ id: '1' }))
    // An example in a member goes with the schema that the member merges into. A later member that limits the values removes it.
    assertEquals(toExample({ allOf: [{ example }, ref('B'), toObject('breed')] }), nothing)
  })

  // The trap: the parser reads the type of a schema with no `type` from its example.
  Deno.test(`${openapi}: a member with no type keeps the type that its example gives`, () => {
    const schemas = { Text: { description: 'Text.', example: 'abc' }, Flag: { description: 'Flag.', example: true } }
    const toType = (member: string) => {
      const { schemas: parsed, issues } = parseDocument(openapi, { ...schemas, D: { allOf: [ref(member), { description: 'D.' }] } })

      return [parsed['D' as RefName]?.type, issues.filter(type => type.startsWith('MISSING_')).length]
    }

    // One warning for each of the two components, and one for `D`.
    assertEquals(toType('Text'), ['string', 3])
    assertEquals(toType('Flag'), ['boolean', 3])
  })

  Deno.test(`${openapi}: a property that two members declare follows the same rule`, () => {
    const Text = { type: 'string', example: 'from Text' }
    const toMember = (p: unknown) => ({ type: 'object', properties: { p } })
    const toP = (first: unknown, second: unknown) =>
      toExamples(toProperty(parseSchema(openapi, { Text, D: { allOf: [toMember(first), toMember(second)] } }), 'p')).example

    // The trap: an override that only describes the property is common, and the example is still valid.
    assertEquals(toP({ type: 'string', example: 'first' }, { description: 'Only a description.' }), new Present('first'))
    assertEquals(toP({ type: 'string', example: 'first' }, { example: 'second' }), new Present('second'))
    // The target of a `$ref` is read into the property, with its example.
    assertEquals(toP(ref('Text'), { description: 'Only a description.' }), new Present('from Text'))
    // The trap: `first` is an example of a string, and the merged property takes only `a` or `b`.
    assertEquals(toP({ type: 'string', example: 'first' }, { enum: ['a', 'b'] }), nothing)
    assertEquals(toP({ type: 'string', example: 'first' }, { type: 'string', minLength: 1 }), nothing)
    // Each of the two adds nothing to the other, so the later wins.
    assertEquals(toP({ type: 'string', example: 'first' }, { type: 'string', example: 'second' }), new Present('second'))
    assertEquals(toP({ type: 'string', example: 'first' }, { type: 'string' }), new Present('first'))
  })

  Deno.test(`${openapi}: the items and the additionalProperties of two members follow the same rule`, () => {
    const first = { type: 'string', example: 'first' }
    const toItems = (second: unknown) => {
      const array = parseSchema(openapi, { D: { allOf: [{ type: 'array', items: first }, { type: 'array', items: second }] } })

      assert(array.type === 'array')

      return toExamples(array.items.resolve()).example
    }
    const toValues = (second: unknown) => {
      const map = parseSchema(openapi, {
        D: { allOf: [{ type: 'object', additionalProperties: first }, { type: 'object', additionalProperties: second }] }
      })

      assert(map.type === 'object')
      const value = map.additionalProperties.valueOr(undefined)
      assert(value !== undefined)

      return toExamples(value.resolve()).example
    }

    assertEquals(toItems({ description: 'Only a description.' }), new Present('first'))
    assertEquals(toItems({ type: 'string', minLength: 1 }), nothing)
    assertEquals(toValues({ description: 'Only a description.' }), new Present('first'))
    assertEquals(toValues({ type: 'string', minLength: 1 }), nothing)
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
        assertEquals(toCollated(union), new Present(example))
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

      // A member that only annotates gives its example to the union, and not to each member.
      const inNote = toUnion({ allOf: [refs, { example }] })
      assertEquals(toMemberNames(inNote), ['Card', 'Bank'])
      assertEquals(toExamples(inNote).example, new Present(example))

      // The trap: a second keyword in the note makes each union member a copy, and the copy took the example of the union.
      for (const allOf of [
        [refs, { description: 'Payment.', example }],
        [{ description: 'Payment.', example }, refs],
        [refs, { 'x-note': 'n', example }]
      ]) {
        const described = toUnion({ allOf })

        assertEquals(toExamples(described).example, new Present(example))
        // Each member keeps what it had: `Card` its own example, `Bank` none.
        assertEquals(
          toMembers(described).map(member => member.example),
          [new Present({ card: 'c' }), nothing]
        )
      }

      // The trap: keeping the note's example off the pairs also kept off the example of a member that limits the values.
      // A union member that only annotates merges into that member, so the pair has its example.
      const xExample = { x: 'e' }
      for (const allOf of [
        [{ [group]: [{ description: 'Any.' }, ref('Bank')] }, toObject('x', { example: xExample })],
        [toObject('x', { example: xExample }), { [group]: [{ description: 'Any.' }, ref('Bank')] }]
      ]) {
        const annotated = toUnion({ allOf })

        assertEquals(toMembers(annotated).map(member => member.example), [new Present(xExample), nothing])
        assertEquals(toExamples(annotated).example, nothing)
      }

      // A member that limits the values merges with each union member. Its example is dropped, and the `$ref`s stay.
      const inMember =toUnion({ allOf: [refs, { type: 'object', example }] })
      assertEquals(toMemberNames(inMember), ['Card', 'Bank'])
      assertEquals(toExamples(inMember).example, nothing)

      const bare = toUnion({ allOf: [{ type: 'object' }, refs] })
      assertEquals(toMemberNames(bare), ['Card', 'Bank'])
      assertEquals(toExamples(bare).example, nothing)
      // A member that stays a `$ref` has the example of its target.
      assertEquals(toCollated(bare), new Present({ card: 'c' }))
    })

    // The trap: only a `$ref` member was compared with what the merge made of it.
    Deno.test(`${openapi}: a ${group} member that the merge does not change keeps its example, as a $ref member does`, () => {
      const inline = { type: 'object', properties: { z: { type: 'string' } }, example: { z: 'inline' } }
      const union = parseSchema(openapi, { ...schemas, D: { allOf: [{ type: 'object' }, { [group]: [ref('Card'), inline] }] } })

      assertEquals(toMemberNames(union), ['Card', 'inline'])
      assertEquals(
        toMembers(union).map(member => member.example),
        [new Present({ card: 'c' }), new Present({ z: 'inline' })]
      )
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
    // Also inside an `allOf` of two or more, where the merge reads it.
    const inner = { allOf: [member], description: 'Inner.' }
    assertEquals(toExamples(parseSchema(openapi, { D: { allOf: [inner, { description: 'D.' }] } })).example, new Present({ id: '1' }))
    // A keyword beside the `allOf` that limits the values merges with the member, as a second member does.
    const limited = { allOf: [member], minProperties: 1 }
    assertEquals(toExamples(parseSchema(openapi, { D: limited })).example, nothing)
    assertEquals(toExamples(parseSchema(openapi, { D: { allOf: [limited, { description: 'D.' }] } })).example, nothing)
    // Also where the merge reads it, as a member of a union.
    assertEquals(toMembers(parseSchema(openapi, { D: { oneOf: [One, toObject('name')] } })), [
      { ...none, example: new Present({ id: '1' }) },
      none
    ])
  })

  // The trap: the parser does not call the merge for one member. It keeps a `$ref` member as a reference with the
  // keywords beside it, and `resolve()` applies them to a copy of the target (#711).
  Deno.test(`${openapi}: the keywords beside a one-member allOf of a $ref follow the rule of a merge`, () => {
    const schemas = {
      B: toObject('id', { example: { id: '1' } }),
      Text: { type: 'string', example: 'abcd' },
      // `C` is `B` at a site with an example of its own.
      C: { allOf: [ref('B')], example: { id: 'c' } }
    }
    const x = { required: ['x'], properties: { x: { type: 'string' } } }
    const toExample = (D: unknown) => toExamples(parseSchema(openapi, { ...schemas, D }).resolve()).example

    // The first case of #711: `{ id: '1' }` has no `x`, so it is not a valid `D`.
    assertEquals(toExample({ type: 'object', ...x, allOf: [ref('B')] }), nothing)
    assertEquals(toExample({ allOf: [ref('Text')], minLength: 3 }), nothing)
    assertEquals(toExample({ allOf: [ref('Text')], enum: ['a', 'b'] }), nothing)
    // Keywords that only annotate, and a `type` that the target has, change no value.
    assertEquals(toExample({ allOf: [ref('B')], description: 'Only a description.', deprecated: true }), new Present({ id: '1' }))
    assertEquals(toExample({ allOf: [ref('B')], nullable: true }), new Present({ id: '1' }))
    assertEquals(toExample({ type: 'object', allOf: [ref('B')] }), new Present({ id: '1' }))
    // A keyword of another type is left out of the copy, so it limits nothing.
    assertEquals(toExample({ allOf: [ref('B')], minLength: 3 }), new Present({ id: '1' }))
    // The example beside the `allOf` is that of the schema.
    assertEquals(toExample({ allOf: [ref('B')], ...x, example: { id: 'own', x: 'own' } }), new Present({ id: 'own', x: 'own' }))
    // Along a chain of references, each site follows the rule: `{ id: 'c' }` is an example of `C`.
    assertEquals(toExample({ allOf: [ref('C')], description: 'Only a description.' }), new Present({ id: 'c' }))
    assertEquals(toExample({ allOf: [ref('C')], ...x }), nothing)
    // Also in a property.
    const D = { type: 'object', properties: { p: { allOf: [ref('B')], ...x } } }
    const p = toProperties(parseSchema(openapi, { ...schemas, D })).p
    assert(p !== undefined && p.type !== 'custom')
    assertEquals(toExamples(p.resolve()).example, nothing)
  })

  Deno.test(`${openapi}: the keywords beside a one-member allOf, oneOf or anyOf of an inline schema follow the rule of a merge`, () => {
    const member = toObject('id', { example: { id: 'm' } })
    const x = { required: ['x'], properties: { x: { type: 'string' } } }
    const toExample = (D: unknown) => toExamples(parseSchema(openapi, { D })).example

    for (const group of ['allOf', 'oneOf', 'anyOf']) {
      assertEquals(toExample({ [group]: [member], description: 'Only a description.' }), new Present({ id: 'm' }))
      assertEquals(toExample({ type: 'object', [group]: [member] }), new Present({ id: 'm' }))
      // The trap: the member won each keyword, so its example hid the one that was written for the schema.
      assertEquals(toExample({ [group]: [member], example: { id: 'own' } }), new Present({ id: 'own' }))
    }

    assertEquals(toExample({ type: 'object', ...x, allOf: [member] }), nothing)
    assertEquals(toExample({ allOf: [member], minProperties: 1 }), nothing)
    // The trap: a `discriminator` or an `xml` says how to read a value. It is not a keyword that limits the values.
    assertEquals(toExample({ oneOf: [member], discriminator: { propertyName: 'id' } }), new Present({ id: 'm' }))
    assertEquals(toExample({ anyOf: [member], discriminator: { propertyName: 'id' } }), new Present({ id: 'm' }))
    assertEquals(toExample({ allOf: [member], xml: { name: 'd' } }), new Present({ id: 'm' }))
  })

  // The trap: a keyword that is beside the `$ref` is not always in the copy. Only one that changes the copy limits the values.
  Deno.test(`${openapi}: a keyword beside a $ref that changes nothing keeps the example of the target`, () => {
    const schemas = {
      Id: { type: 'string', format: 'uuid', minLength: 3, example: 'abc' },
      Count: { type: 'integer', minimum: 1, example: 2 },
      Tags: { type: 'array', items: { type: 'string' }, example: ['a'] }
    }
    // An annotation makes `resolve()` give a copy, and not the shared `Id`.
    const note = { description: 'Makes a copy.' }
    const toExample = (D: unknown) => toExamples(parseSchema(openapi, { ...schemas, D }).resolve()).example

    // The value that the target has.
    assertEquals(toExample({ allOf: [ref('Id')], ...note, format: 'uuid', minLength: 3 }), new Present('abc'))
    // A value that the copy leaves out: an integer has no format `uuid`, and a string no member `1`.
    assertEquals(toExample({ allOf: [ref('Count')], ...note, format: 'uuid' }), new Present(2))
    assertEquals(toExample({ allOf: [ref('Id')], ...note, enum: [1, 2] }), new Present('abc'))
    // `false` says the same as no keyword.
    assertEquals(toExample({ allOf: [ref('Tags')], ...note, uniqueItems: false }), new Present(['a']))
    // A keyword that changes the copy.
    assertEquals(toExample({ allOf: [ref('Id')], ...note, minLength: 4 }), nothing)
    assertEquals(toExample({ allOf: [ref('Tags')], ...note, uniqueItems: true }), nothing)
  })

  // The trap: `resolveSchemaRefOnce` copies a reference with the keywords of the site that points at it. The type
  // of the target is not known then, so the copy keeps the two sites, and `resolve()` applies them in turn.
  Deno.test(`${openapi}: a reference copied with the keywords of another site resolves as the chain does`, () => {
    const schemas = {
      B: toObject('id', { example: { id: '1' } }),
      C: { allOf: [ref('B')], example: { id: 'c' } }
    }
    const toBoth = (D: unknown) => {
      const site = parseSchema(openapi, { ...schemas, D })
      assert(site.isRef())
      const step = site.resolveOnce()
      assert(step.isRef())

      return [toExamples(site.resolve()).example, toExamples(step.clone(site).resolve()).example]
    }
    const c = new Present({ id: 'c' })
    const d = new Present({ id: 'd' })

    assertEquals(toBoth({ allOf: [ref('C')], description: 'Only a description.' }), [c, c])
    // An object does not take `minLength`, and it does not take the example `oops`.
    assertEquals(toBoth({ allOf: [ref('C')], minLength: 3 }), [c, c])
    assertEquals(toBoth({ allOf: [ref('C')], example: 'oops' }), [c, c])
    assertEquals(toBoth({ allOf: [ref('C')], minProperties: 1 }), [nothing, nothing])
    assertEquals(toBoth({ allOf: [ref('C')], example: { id: 'd' } }), [d, d])
  })

  // The trap: a member beside a kept `$ref` merges with nothing, so it is still the schema its example was written on.
  Deno.test(`${openapi}: in an intersection, a member loses its example only when another member merges into it`, () => {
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

    assertEquals(toParts({ allOf: [ref('Node'), ref('A')] }), {
      own: nothing,
      members: ['Node', new Present({ a: 'a' })],
      collated: new Present({ id: 'node', a: 'a' })
    })
    // `A` and the third member merge into one member, which is neither of them.
    assertEquals(toParts({ allOf: [ref('Node'), ref('A'), toObject('b', { example: { b: 'b' } })] }).members, ['Node', nothing])
    assertEquals(toParts({ allOf: [ref('Node'), ref('A')], example: { id: 'own', a: 'own' } }), {
      own: new Present({ id: 'own', a: 'own' }),
      members: ['Node', new Present({ a: 'a' })],
      collated: new Present({ id: 'own', a: 'own' })
    })
  })

  // The settings decide which members merge. The rule for examples has no setting of its own: it follows the merge.
  Deno.test(`${openapi}: parse.intersections decides which members merge, and only a merge changes the examples`, () => {
    const Pet = toObject('id', { example: { id: '1' } })
    const breed = toObject('breed', { example: { breed: 'lab' } })
    const age = toObject('age', { example: { age: '3' } })
    const note = { description: 'Here.', example: { id: '2' } }
    const toParts = (allOf: unknown[], intersections: SystemSettings['intersections']) => {
      const schema = parseDocument(openapi, { Pet, D: { allOf } }, { intersections }).schemas['D' as RefName]

      assert(schema !== undefined && !schema.isRef())

      return {
        type: schema.type,
        own: schema.example,
        members:
          schema.type === 'intersection'
            ? schema.members.map(member => (member.isRef() ? member.resolve().example : member.example))
            : [],
        collated: toCollated(schema)
      }
    }
    const pet = new Present({ id: '1' })

    // `merge`: `Pet` merges with the other member, and the two limit the values. `all`: `Pet` stays apart, and both keep their examples.
    assertEquals(toParts([ref('Pet'), breed], 'merge'), { type: 'object', own: nothing, members: [], collated: nothing })
    assertEquals(toParts([ref('Pet'), breed], 'all'), {
      type: 'intersection',
      own: nothing,
      members: [pet, new Present({ breed: 'lab' })],
      collated: new Present({ id: '1', breed: 'lab' })
    })

    // A member that only annotates: its example is that of the merged schema, or stays its own beside the kept `$ref`.
    assertEquals(toParts([ref('Pet'), note], 'merge'), { type: 'object', own: new Present({ id: '2' }), members: [], collated: new Present({ id: '2' }) })
    assertEquals(toParts([ref('Pet'), note], 'all'), {
      type: 'intersection',
      own: nothing,
      members: [pet, new Present({ id: '2' })],
      collated: new Present({ id: '2' })
    })

    // With `all`, the two inline members still merge with each other, so the rule still applies to them.
    assertEquals(toParts([ref('Pet'), breed, age], 'merge').own, nothing)
    assertEquals(toParts([ref('Pet'), breed, age], 'all').members, [pet, nothing])
  })

  Deno.test(`${openapi}: with parse.allOf latestWins, a later member of another type replaces the earlier ones, with its example`, () => {
    const allOf = [
      { type: 'string', example: 'first' },
      { type: 'integer', example: 2 }
    ]
    const { schemas } = parseDocument(openapi, { D: { allOf } }, { allOf: 'latestWins' })
    const schema = schemas['D' as RefName]

    assert(schema !== undefined)
    // Nothing merged: the result is the second member, as it is in the document.
    assertEquals(toExamples(schema), { type: 'integer', example: new Present(2), examples: nothing })
  })

  // The trap: the merge writes the property as an `allOf` of the kept `$ref` and the other schema, and the parser reads that `allOf` again.
  Deno.test(`${openapi}: a property that is a kept $ref in one member keeps the example of the other member`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') }, example: { id: 'node' } })
    const toMember = (p: unknown) => ({ type: 'object', properties: { p } })
    const inline = { type: 'object', properties: { x: { type: 'string' } }, example: { x: 'second' } }
    const p = toProperty(parseSchema(openapi, { Node, D: { allOf: [toMember(ref('Node')), toMember(inline)] } }), 'p')

    assert(p.type === 'intersection')
    assertEquals(
      p.members.map(member => (member.isRef() ? member.$ref.split('/').at(-1) : member.example)),
      ['Node', new Present({ x: 'second' })]
    )
    assertEquals(toCollated(p), new Present({ id: 'node', x: 'second' }))
  })

  // The trap: `A` joins the kept `$ref` where the merge reads the target of a `$ref` itself.
  Deno.test(`${openapi}: a union member that is an intersection keeps the example of its one member that is not a $ref`, () => {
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
      ['Node', [['a'], new Present({ a: 'a' })]]
    )
  })

  // The trap: `nullable` moves from the member to the intersection. A `null` example that stays on the member is not valid there.
  Deno.test(`${openapi}: an intersection takes the null example of a nullable member with its nullable`, () => {
    const Node = toObject('id', { properties: { id: { type: 'string' }, child: ref('D') } })
    const nullable = openapi.startsWith('3.0') ? { type: 'object', nullable: true } : { type: ['object', 'null'] }
    const A = { ...nullable, properties: { a: { type: 'string' } }, example: null }
    // The inner `allOf` gives the merge a `$ref` to `A`, which it reads itself.
    const { schemas, issues } = parseDocument(openapi, { Node, A, D: { allOf: [ref('Node'), { allOf: [ref('A')] }] } })
    const D = schemas['D' as RefName]

    assert(D?.type === 'intersection')
    assertEquals([D.nullable, D.example], [true, new Present(null)])
    assertEquals(
      D.members.map(member => (member.isRef() ? member.$ref.split('/').at(-1) : member.example)),
      ['Node', nothing]
    )
    assertEquals(issues.filter(type => type === 'INVALID_EXAMPLE'), [])
  })
}

// The trap: `nullable` beside the `allOf` merges into each member of the union, but the example beside it goes on the union.
Deno.test('3.0.3: a null example beside a nullable allOf is valid for the union that the merge gives', () => {
  const schemas = { Base: toObject('id'), A: toObject('a'), B: toObject('b') }
  const allOf = [ref('Base'), { oneOf: [ref('A'), ref('B')] }]
  const { schemas: parsed, issues } = parseDocument('3.0.3', { ...schemas, D: { nullable: true, allOf, example: null } })
  const union = parsed['D' as RefName]

  assert(union?.type === 'union')
  assertEquals([union.nullable, union.example], [true, new Present(null)])
  assertEquals(issues.filter(type => type === 'INVALID_EXAMPLE'), [])
  // An `allOf` that is not nullable gives a union that is not nullable.
  assertEquals(parseSchema('3.0.3', { ...schemas, D: { allOf } }).nullable, false)
})

for (const openapi of ['3.1.0', '3.2.0']) {
  // The second case of #711: `example` and `examples` came from two schemas, and a reader that takes `examples` first showed `B`'s.
  Deno.test(`${openapi}: a one-member allOf of a $ref takes example and examples from one schema`, () => {
    const B = toObject('id', { example: { id: '1' }, examples: [{ id: '1' }, { id: '2' }] })
    const own = { id: 'own' }
    const toBoth = (D: unknown) => {
      const { example, examples } = toExamples(parseSchema(openapi, { B, D }).resolve())

      return { example, examples }
    }

    assertEquals(toBoth({ allOf: [ref('B')], example: own }), { example: new Present(own), examples: nothing })
    assertEquals(toBoth({ allOf: [ref('B')], examples: [own] }), { example: new Present(own), examples: new Present([own]) })
    // Keywords beside a `$ref` are read as a one-member `allOf`.
    assertEquals(toBoth({ ...ref('B'), example: own }), { example: new Present(own), examples: nothing })
    assertEquals(toBoth({ ...ref('B'), required: ['x'], properties: { x: { type: 'string' } } }), { example: nothing, examples: nothing })
    assertEquals(toBoth({ ...ref('B'), description: 'Only a description.' }), {
      example: new Present({ id: '1' }),
      examples: new Present([{ id: '1' }, { id: '2' }])
    })
    // An entry that an object does not take is left out. With no entry left, the site has no examples.
    assertEquals(toBoth({ allOf: [ref('B')], examples: ['text', own] }), { example: new Present(own), examples: new Present([own]) })
    assertEquals(toBoth({ allOf: [ref('B')], examples: ['text'] }), {
      example: new Present({ id: '1' }),
      examples: new Present([{ id: '1' }, { id: '2' }])
    })
  })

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

  // The trap: `B` keeps its examples here, and its `example` stayed beside the `examples` of the place.
  Deno.test(`${openapi}: the examples of the place replace the example and the examples of a member that keeps them`, () => {
    const B = toObject('id', { examples: [{ id: '1' }, { id: '2' }] })
    const examples = [{ id: 'own' }]
    const expected = { type: 'object', example: new Present(examples[0]), examples: new Present(examples) }
    const note = { description: 'Only a description.' }

    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), note], examples } })), expected)
    assertEquals(toExamples(parseSchema(openapi, { B, D: { allOf: [ref('B'), { ...note, examples }] } })), expected)
  })
}
