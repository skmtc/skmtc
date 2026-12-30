/**
 * The parser and `extractInlineSchemas` give one schema one key. A host can
 * run the step before the parse or leave it out, and the components are the
 * same, but for a schema that the parser merges from others. The step reads
 * an `allOf` member first, so the merged schema has a `$ref` to the member's
 * component. The parser merges first, so the merged schema has a component
 * of its own. A union with `type` next to its `oneOf` is merged into each
 * member too, but a member that the merge does not change stays as the
 * document has it, so the components are the same.
 */

import { Present } from '@/dsl/Nothing.ts'
import { assert, assertEquals, assertNotEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const choice = { type: 'string', enum: ['a', 'b'] }
const json = (schema: unknown) => ({ 'application/json': { schema } })

/** A document with an inline schema in each kind of place. */
const toDocument = (openapi: string): Record<string, unknown> => ({
  openapi,
  info: { title: 't', version: '1' },
  paths: {
    '/users/{id}': {
      parameters: [{ name: 'trace', in: 'header', schema: choice }],
      get: {
        parameters: [
          { name: 'status', in: 'query', schema: choice },
          { name: 'filter', in: 'query', content: json(toObject({ by: choice })) },
          { $ref: '#/components/parameters/Sort' }
        ],
        responses: {
          '200': {
            description: 'ok',
            headers: { 'X-Rate': { schema: choice } },
            content: json({ type: 'array', items: toObject({ id: text }) })
          },
          '404': { $ref: '#/components/responses/NotFound' }
        }
      },
      post: {
        requestBody: {
          content: { ...json(toObject({ name: text })), 'text/csv': { schema: toObject({ row: text }) } }
        },
        responses: {
          '201': { description: 'made', content: json(toObject({ id: text })) },
          '400': { description: 'bad', content: json(toObject({ message: text })) }
        }
      }
    }
  },
  components: {
    parameters: { Sort: { name: 'sort', in: 'query', schema: choice } },
    headers: { Rate: { schema: choice } },
    requestBodies: { User: { content: json(toObject({ name: text })) } },
    responses: {
      NotFound: { description: 'none', headers: { 'X-Why': { schema: choice } }, content: json(toObject({ message: text })) }
    },
    schemas: {
      Base: toObject({ kind: { oneOf: [toObject({ a: text }), text] } }),
      Pet: { allOf: [ref('Base'), toObject({ owner: toObject({ name: text }), tags: { type: 'object', additionalProperties: choice } })] },
      // A key that the body of `POST /users/{id}` wants: that one gets a counter.
      CreateApiUsersIdBody: toObject({ taken: text })
    }
  }
})

/** The keys of the component schemas of the parsed document, and the issues of the parse. */
const toParsed = (document: unknown) => {
  const context = new ParseContext({
    input: { type: 'oas', value: toDocumentObject(document, 'the document') },
    logger: log.getLogger(),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['parse']))
  const schemas: Record<string, OasSchema | OasRef<'schema'>> = parsed.value.components?.schemas ?? {}

  return {
    schemas,
    keys: Object.keys(schemas).toSorted(),
    issues: context.issues.map(({ type, location }) => `${type} ${location}`)
  }
}

/** The members of a union component (the name of a ref, or the type of a schema in place) and the mapping of its discriminator. */
const toUnion = (schema: OasSchema | OasRef<'schema'> | undefined) => {
  assert(schema !== undefined && !schema.isRef() && schema.type === 'union', 'not a union')

  return {
    members: schema.members.map((member): string => (member.isRef() ? member.refName : member.type)),
    mapping: schema.discriminator.map(({ mapping }) => mapping).valueOr(undefined)
  }
}

type DocumentParts = { paths?: Record<string, unknown>; components?: Record<string, unknown> }

/** The parse of a document alone, the step on it, and the parse after the step. */
const toBoth = (openapi: string, { paths = {}, components }: DocumentParts) => {
  const document = { openapi, info: { title: 't', version: '1' }, paths, components }
  const step = extractInlineSchemas({ document: toDocumentObject(document, 'the document') })

  return { alone: toParsed(document), step, after: toParsed(step.document) }
}

const ok = (schema: unknown) => ({ responses: { '200': { description: 'ok', content: json(schema) } } })

/** `Pet` has `kind` from `Base`. Only the parser alone gives it these components. */
const inherited = ['Pet_allOf_properties_kind', 'Pet_allOf_properties_kind_oneOf_0']

/** `Pet` has these from its own `allOf` member. They are schemas of the merged `Pet`, with no position in the document. */
const merged = ['Pet_allOf_properties_owner', 'Pet_allOf_properties_tags', 'Pet_allOf_properties_tags_additionalProperties']

/** The properties of an object: the `$ref` of a ref, or the type of a schema in place. */
const toProperties = (schema: OasSchema | OasRef<'schema'> | undefined): Record<string, string> => {
  assert(schema !== undefined && !schema.isRef() && schema.type === 'object', 'not an object')

  return Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([name, property]) => [name, property.isRef() ? property.$ref : property.type])
  )
}

/** The `$ref` of each member of a union component, or the type of a member in place. */
const toMemberRefs = (schema: OasSchema | OasRef<'schema'> | undefined): string[] => {
  assert(schema !== undefined && !schema.isRef() && schema.type === 'union', 'not a union')

  return schema.members.map(member => (member.isRef() ? member.$ref : member.type))
}

/** The schema that the property `name` of the object `schema` refers to. */
const toPropertyTarget = (schema: OasSchema | OasRef<'schema'> | undefined, name: string) => {
  assert(schema !== undefined && !schema.isRef() && schema.type === 'object', 'not an object')

  const property = schema.properties?.[name]

  assert(property?.isRef(), 'not a ref')

  return property.resolve()
}

/** The names that the object `schema` requires. */
const toRequired = (schema: OasSchema | OasRef<'schema'> | undefined) => {
  assert(schema !== undefined && !schema.isRef() && schema.type === 'object', 'not an object')

  return schema.required
}

/** A member that is null only, as each version writes it. */
const nullMembers = [
  { openapi: '3.0.3', none: { nullable: true, enum: [null] } },
  { openapi: '3.1.0', none: { type: 'null' } },
  { openapi: '3.2.0', none: { type: 'null' } }
]

for (const { openapi, none } of nullMembers) {
  Deno.test(`${openapi} a union with a \`null\` member first: each member has its index of the document, and the step moves it`, () => {
    const p = { anyOf: [none, toObject({ a: text }), toObject({ b: text })] }
    const { alone, step, after } = toBoth(openapi, { components: { schemas: { Holder: toObject({ p }) } } })

    // The trap: the parser took the `null` member out and counted again, so the two objects were members 0 and 1.
    assertEquals(alone.keys, ['Holder', 'Holder_properties_p', 'Holder_properties_p_anyOf_1', 'Holder_properties_p_anyOf_2'])
    assertEquals(step.extracted, [
      { key: 'Holder_properties_p_anyOf_1', pointer: '#/components/schemas/Holder/properties/p/anyOf/1' },
      { key: 'Holder_properties_p_anyOf_2', pointer: '#/components/schemas/Holder/properties/p/anyOf/2' },
      { key: 'Holder_properties_p', pointer: '#/components/schemas/Holder/properties/p' }
    ])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })

  Deno.test(`${openapi} a \`$ref\` to a member behind a \`null\` member: the member is the one model of its target (#678)`, () => {
    const owner = {
      anyOf: [
        none,
        toObject({ a: text, home: toObject({ fromA: text }) }),
        toObject({ b: text, home: toObject({ fromB: text }) })
      ]
    }
    const target = '#/components/schemas/Pet/properties/owner/anyOf/1'
    const { alone, after } = toBoth(openapi, {
      components: { schemas: { Pet: toObject({ owner }), Other: toObject({ o: { $ref: target } }) } }
    })

    // The step moves the union, so the `$ref` then names the member below the component.
    const moved = '#/components/schemas/Pet_properties_owner/anyOf/1'

    for (const { parsed: { keys, schemas, issues }, wanted } of [{ parsed: alone, wanted: target }, { parsed: after, wanted: moved }]) {
      // The trap: the object with `a` was the component `…_anyOf_0`, and `Other.o` was a second model of it.
      assertEquals(keys, [
        'Other',
        'Pet',
        'Pet_properties_owner',
        'Pet_properties_owner_anyOf_1_properties_home',
        'Pet_properties_owner_anyOf_2',
        'Pet_properties_owner_anyOf_2_properties_home'
      ])
      assertEquals(toMemberRefs(schemas.Pet_properties_owner), [wanted, '#/components/schemas/Pet_properties_owner_anyOf_2'])
      assertEquals(toProperties(schemas.Other), { o: wanted })
      // The trap: the `home` of the target was the `home` of the object with `b`.
      assertEquals(toProperties(toPropertyTarget(schemas.Other, 'o')), {
        a: 'string',
        home: '#/components/schemas/Pet_properties_owner_anyOf_1_properties_home'
      })
      assertEquals(toProperties(schemas.Pet_properties_owner_anyOf_1_properties_home), { fromA: 'string' })
      assertEquals(issues, [])
    }
  })

  Deno.test(`${openapi} a \`null\` member between two members: the member after it keeps its index`, () => {
    const p = { oneOf: [toObject({ a: text }), none, toObject({ b: text })] }
    const { alone, after } = toBoth(openapi, { components: { schemas: { Holder: toObject({ p }) } } })

    assertEquals(alone.keys, ['Holder', 'Holder_properties_p', 'Holder_properties_p_oneOf_0', 'Holder_properties_p_oneOf_2'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })

  Deno.test(`${openapi} a \`type\` next to a union takes a member out: a \`$ref\` to the next member gives one model`, () => {
    // `type: object` leaves the string out of the union, so the two objects were members 0 and 1.
    const Holder = { type: 'object', anyOf: [text, toObject({ a: text }), toObject({ b: text })] }
    const target = '#/components/schemas/Holder/anyOf/1'
    const { alone, after } = toBoth(openapi, {
      components: { schemas: { Holder, Other: toObject({ o: { $ref: target } }) } }
    })

    for (const { keys, schemas, issues } of [alone, after]) {
      assertEquals(keys, ['Holder', 'Holder_anyOf_2', 'Other'])
      assertEquals(toMemberRefs(schemas.Holder), [target, '#/components/schemas/Holder_anyOf_2'])
      assertEquals(toProperties(toPropertyTarget(schemas.Other, 'o')), { a: 'string' })
      assertEquals(issues, [])
    }
  })

  const home = toObject({ street: text })
  const first = toObject({ a: text, home })
  const second = toObject({ b: text, home })

  /** The key of the schema at `steps` below the union `p`. */
  const toKeyBelow = (steps: string) => `Holder_properties_p_${steps.replaceAll('/', '_')}`

  // `place` is the member that the `$ref` names, `merged` is the trail of that member in the union, and `own` is the `home` of the target.
  for (const { title, union, place, merged, own } of [
    { title: 'a union', union: { anyOf: [first, second] }, place: 'anyOf/0', merged: 'anyOf/merged/0', own: 'anyOf/0/properties/home' },
    {
      title: 'a union with a `null` member first',
      union: { anyOf: [none, first, second] },
      place: 'anyOf/1',
      merged: 'anyOf/merged/1',
      own: 'anyOf/1/properties/home'
    },
    {
      title: 'a union in a union',
      union: { oneOf: [{ oneOf: [first, second] }, toObject({ c: text, home })] },
      place: 'oneOf/0/oneOf/0',
      merged: 'oneOf/merged/0/oneOf/0',
      own: 'oneOf/0/oneOf/0/properties/home'
    },
    // The parser reads the `allOf` of the target at `anyOf/0/allOf`, so the merged member cannot have that trail.
    {
      title: 'a union with a member that has an `allOf`',
      union: { anyOf: [{ allOf: [first] }, second] },
      place: 'anyOf/0',
      merged: 'anyOf/merged/0',
      own: 'anyOf/0/allOf/properties/home'
    }
  ]) {
    Deno.test(`${openapi} keywords next to ${title} change a member: a \`$ref\` to the member gives the member of the document`, () => {
      // The keywords make `street` required in the `home` of each member of the union.
      const p = { properties: { home: { required: ['street'] } }, ...union }
      const target = `#/components/schemas/Holder/properties/p/${place}`
      const { alone, after } = toBoth(openapi, {
        components: { schemas: { Holder: toObject({ p }), Other: toObject({ o: { $ref: target } }) } }
      })
      const member = toKeyBelow(merged)

      for (const { schemas, issues } of [alone, after]) {
        // The member of the union is a merged schema. It and its `home` have a trail that is the pointer of no schema.
        assert(toMemberRefs(schemas.Holder_properties_p).includes(`#/components/schemas/${member}`), 'the member has no trail of its own')
        assertEquals(toProperties(schemas[member]).home, `#/components/schemas/${member}_properties_home`)
        assertEquals(toRequired(schemas[`${member}_properties_home`]), ['street'])
        // The trap: the merged `home` had the trail of the `home` of the target, so the target got it, with `street` required.
        assertEquals(toProperties(toPropertyTarget(schemas.Other, 'o')), {
          a: 'string',
          home: `#/components/schemas/${toKeyBelow(own)}`
        })
        assertEquals(toRequired(schemas[toKeyBelow(own)]), [])
        assertEquals(issues, [])
      }

      assertEquals(after.keys, alone.keys)
    })
  }

  Deno.test(`${openapi} a \`$ref\` to a key \`merged\` of a member: the schema there is not the merged member`, () => {
    // No keyword of a schema is `merged`, but a `$ref` can name any key. The parser then reads the schema at `anyOf/0/merged`.
    const p = { properties: { home: { required: ['street'] } }, anyOf: [{ ...first, merged: toObject({ m: text, home }) }, second] }
    const target = '#/components/schemas/Holder/properties/p/anyOf/0/merged'
    const { alone, after } = toBoth(openapi, {
      components: { schemas: { Holder: toObject({ p }), Other: toObject({ o: { $ref: target } }) } }
    })

    for (const { schemas } of [alone, after]) {
      assertEquals(toProperties(toPropertyTarget(schemas.Other, 'o')), {
        m: 'string',
        home: '#/components/schemas/Holder_properties_p_anyOf_0_merged_properties_home'
      })
      assertEquals(toRequired(schemas.Holder_properties_p_anyOf_0_merged_properties_home), [])
      assertEquals(toRequired(schemas.Holder_properties_p_anyOf_merged_0_properties_home), ['street'])
    }

    assertEquals(after.keys, alone.keys)
  })
}

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} the parser alone and the step before the parser give the same components`, () => {
    const document = toDocument(openapi)
    const alone = toParsed(document)
    const step = extractInlineSchemas({ document: toDocumentObject(document, 'the document') })
    const after = toParsed(step.document)

    assertEquals(alone.keys, [...after.keys, ...inherited].toSorted())
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    // The step moved each schema that has a position in the document. The
    // parser still makes the schemas of a merged `allOf` components.
    assertEquals(after.keys, [...Object.keys(step.document.components?.schemas ?? {}), ...merged].toSorted())
    assertNotEquals(step.extracted, [])
  })

  Deno.test(`${openapi} a union in a union: each member has the steps of its pointer, and the step moves it`, () => {
    // The parser reads the three objects as the members of one union.
    const p = { oneOf: [{ oneOf: [toObject({ a: text }), toObject({ b: text })] }, toObject({ c: text })] }
    const { alone, step, after } = toBoth(openapi, { components: { schemas: { Holder: toObject({ p }) } } })

    // The trap: the parser counted the members of the one union, so the three objects were members 0, 1 and 2.
    assertEquals(alone.keys, [
      'Holder',
      'Holder_properties_p',
      'Holder_properties_p_oneOf_0_oneOf_0',
      'Holder_properties_p_oneOf_0_oneOf_1',
      'Holder_properties_p_oneOf_1'
    ])
    assertEquals(step.extracted, [
      { key: 'Holder_properties_p_oneOf_0_oneOf_0', pointer: '#/components/schemas/Holder/properties/p/oneOf/0/oneOf/0' },
      { key: 'Holder_properties_p_oneOf_0_oneOf_1', pointer: '#/components/schemas/Holder/properties/p/oneOf/0/oneOf/1' },
      { key: 'Holder_properties_p_oneOf_1', pointer: '#/components/schemas/Holder/properties/p/oneOf/1' },
      { key: 'Holder_properties_p', pointer: '#/components/schemas/Holder/properties/p' }
    ])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })

  for (const { place, name } of [{ place: 'oneOf/1', name: 'c' }, { place: 'oneOf/0/oneOf/1', name: 'b' }]) {
    Deno.test(`${openapi} a \`$ref\` to \`${place}\` of a union in a union: the member is the one model of its target (#678)`, () => {
      const p = {
        oneOf: [
          { oneOf: [toObject({ a: text, home: toObject({ fromA: text }) }), toObject({ b: text, home: toObject({ fromB: text }) })] },
          toObject({ c: text, home: toObject({ fromC: text }) })
        ]
      }
      const target = `#/components/schemas/Holder/properties/p/${place}`
      const { alone, after } = toBoth(openapi, {
        components: { schemas: { Holder: toObject({ p }), Other: toObject({ o: { $ref: target } }) } }
      })
      const key = `Holder_properties_p_${place.replaceAll('/', '_')}`

      // The step moves the union, so the `$ref` then names the member below the component.
      const moved = `#/components/schemas/Holder_properties_p/${place}`

      for (const { parsed: { keys, schemas, issues }, wanted } of [{ parsed: alone, wanted: target }, { parsed: after, wanted: moved }]) {
        // The trap: `oneOf/1` was the index of the object with `b`, so the target got its name and its `home`.
        assert(!keys.includes(key), 'the target is a second component')
        assert(toMemberRefs(schemas.Holder_properties_p).includes(wanted), 'the union does not refer to the target')
        assertEquals(toProperties(toPropertyTarget(schemas.Other, 'o')), {
          [name]: 'string',
          home: `#/components/schemas/${key}_properties_home`
        })
        assertEquals(toProperties(schemas[`${key}_properties_home`]), { [`from${name.toUpperCase()}`]: 'string' })
        assertEquals(issues, [])
      }
    })
  }

  Deno.test(`${openapi} an \`allOf\` merges a property that is a union in two members: a member has the steps of the two that made it`, () => {
    // Of the four pairs, the two strings merge, and the two objects merge.
    const Holder = {
      allOf: [
        toObject({ p: { anyOf: [text, toObject({ a: text })] } }),
        toObject({ p: { anyOf: [toObject({ b: text }), { type: 'string', minLength: 1 }] } })
      ]
    }
    const { alone, after } = toBoth(openapi, { components: { schemas: { Holder } } })

    // The object is member 1 of the first union with member 0 of the second.
    assertEquals(alone.keys, ['Holder', 'Holder_allOf_properties_p', 'Holder_allOf_properties_p_anyOf_1_0'])
    assertEquals(toProperties(alone.schemas.Holder_allOf_properties_p_anyOf_1_0), { a: 'string', b: 'string' })
    assertEquals(after.keys, alone.keys)
    assertEquals([...alone.issues, ...after.issues], [])
  })

  for (const group of ['oneOf', 'anyOf']) {
    Deno.test(`${openapi} a \`type\` next to an ${group} of refs changes no member: the union refers to each component`, () => {
      const { alone, after } = toBoth(openapi, {
        components: {
          schemas: {
            Holder: { type: 'object', [group]: [ref('A'), ref('B')] },
            A: toObject({ a: toObject({ x: text }) }),
            B: toObject({ b: text })
          }
        }
      })

      // The trap: the parser read each target into the merge, and made a copy of it under `Holder_oneOf_0`.
      assertEquals(alone.keys, ['A', 'A_properties_a', 'B', 'Holder'])
      assertEquals(toUnion(alone.schemas.Holder).members, ['A', 'B'])
      assertEquals(after.keys, alone.keys)
      assertEquals(toUnion(after.schemas.Holder).members, ['A', 'B'])
      assertEquals([...alone.issues, ...after.issues], [])
    })

    Deno.test(`${openapi} a \`type\` next to an ${group} of objects in place: the step gives the keys of the parser alone`, () => {
      const { alone, step, after } = toBoth(openapi, {
        components: { schemas: { Holder: { type: 'object', [group]: [toObject({ a: text }), toObject({ b: text })] } } }
      })

      assertEquals(step.extracted.map(({ key }) => key), [`Holder_${group}_0`, `Holder_${group}_1`])
      assertEquals(alone.keys, ['Holder', `Holder_${group}_0`, `Holder_${group}_1`])
      // The trap: the parser made `Holder_oneOf_02` from the merge of `type` into the `$ref` that the step wrote.
      assertEquals(after.keys, alone.keys)
      assertEquals(toUnion(after.schemas.Holder).members, [`Holder_${group}_0`, `Holder_${group}_1`])
      assertEquals([...alone.issues, ...after.issues], [])
    })
  }

  Deno.test(`${openapi} a member that the keywords next to the union change is a component of its own`, () => {
    // `required` adds `id` to `A`. `B` requires it already.
    const { alone, after } = toBoth(openapi, {
      components: {
        schemas: {
          Holder: { type: 'object', required: ['id'], oneOf: [ref('A'), ref('B')] },
          A: toObject({ id: text, a: text }),
          B: { ...toObject({ id: text, b: text }), required: ['id'] }
        }
      }
    })

    assertEquals(alone.keys, ['A', 'B', 'Holder', 'Holder_oneOf_merged_0'])
    assertEquals(toUnion(alone.schemas.Holder).members, ['Holder_oneOf_merged_0', 'B'])
    assertEquals(after.keys, alone.keys)
    assertEquals(toUnion(after.schemas.Holder).members, ['Holder_oneOf_merged_0', 'B'])
  })

  Deno.test(`${openapi} properties next to a union of refs: each member is the merged schema, a component of its own`, () => {
    const { alone, after } = toBoth(openapi, {
      components: {
        schemas: {
          Holder: { ...toObject({ id: text }), oneOf: [ref('A'), ref('B')] },
          A: toObject({ a: text }),
          B: toObject({ b: text })
        }
      }
    })

    assertEquals(alone.keys, ['A', 'B', 'Holder', 'Holder_oneOf_merged_0', 'Holder_oneOf_merged_1'])
    assertEquals(toUnion(alone.schemas.Holder).members, ['Holder_oneOf_merged_0', 'Holder_oneOf_merged_1'])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a discriminator mapping that selects a member by pointer stays as written, and names the members`, () => {
    const mapping = { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' }
    const { alone, after } = toBoth(openapi, {
      components: {
        schemas: {
          Pet: { type: 'object', oneOf: [ref('Cat'), ref('Dog')], discriminator: { propertyName: 'kind', mapping } },
          Cat: toObject({ kind: text }),
          Dog: toObject({ kind: text })
        }
      }
    })

    assertEquals(toUnion(alone.schemas.Pet), { members: ['Cat', 'Dog'], mapping })
    assertEquals(toUnion(after.schemas.Pet), { members: ['Cat', 'Dog'], mapping })
    assertEquals(alone.keys, ['Cat', 'Dog', 'Pet'])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a member that an \`allOf\` defines stays a $ref: the merge compares it with its own \`allOf\` merged`, () => {
    // The usual shape of a subtype. The trap: the target was compared as the
    // document has it, with its `allOf`, so the member was always a copy.
    const mapping = { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' }
    const { alone, after } = toBoth(openapi, {
      components: {
        schemas: {
          Pet: { type: 'object', oneOf: [ref('Cat'), ref('Dog')], discriminator: { propertyName: 'kind', mapping } },
          Base: { ...toObject({ kind: text }), required: ['kind'] },
          Cat: { allOf: [ref('Base'), toObject({ meow: text })] },
          Dog: { allOf: [ref('Base'), { ...toObject({ bark: text }), required: ['bark'] }] }
        }
      }
    })

    assertEquals(toUnion(alone.schemas.Pet), { members: ['Cat', 'Dog'], mapping })
    assertEquals(alone.keys, ['Base', 'Cat', 'Dog', 'Pet'])
    assertEquals(toUnion(after.schemas.Pet), { members: ['Cat', 'Dog'], mapping })
    assertEquals(after.keys, alone.keys)
    assertEquals([...alone.issues, ...after.issues], [])
  })

  Deno.test(`${openapi} a member $ref to a union of the same kind: its members are members of this union, each a $ref`, () => {
    // The trap: the `$ref` to `Inner` stayed one member, so the union had no
    // member that the discriminator names.
    const leaf = (kind: string) => ({ ...toObject({ kind: { type: 'string', enum: [kind] } }), required: ['kind'] })
    const { alone, after } = toBoth(openapi, {
      components: {
        schemas: {
          Holder: { type: 'object', oneOf: [ref('Inner'), ref('C')], discriminator: { propertyName: 'kind' } },
          Inner: { oneOf: [ref('A'), ref('B')] },
          A: leaf('a'),
          B: leaf('b'),
          C: leaf('c')
        }
      }
    })

    for (const { schemas, keys } of [alone, after]) {
      const holder = schemas.Holder

      assertEquals(toUnion(holder).members, ['A', 'B', 'C'])
      assert(holder !== undefined && !holder.isRef() && holder.type === 'union' && holder.isDiscriminable())
      assertEquals(keys, ['A', 'B', 'C', 'Holder', 'Inner'])
    }
  })

  for (const [place, holder] of Object.entries({
    before: { type: 'object', required: ['kind'], oneOf: [ref('Cat'), ref('Dog')] },
    after: { type: 'object', oneOf: [ref('Cat'), ref('Dog')], required: ['kind'] }
  })) {
    Deno.test(`${openapi} \`required\` ${place} the oneOf names what each member requires, in another order or twice: each member stays a $ref`, () => {
      // The trap: `required` was compared as a list, so `[name, kind]` was not `[kind, name]`.
      const { alone, after } = toBoth(openapi, {
        components: {
          schemas: {
            Holder: holder,
            Cat: { ...toObject({ name: text, kind: text }), required: ['name', 'kind'] },
            Dog: { ...toObject({ kind: text }), required: ['kind', 'kind'] }
          }
        }
      })

      assertEquals(toUnion(alone.schemas.Holder).members, ['Cat', 'Dog'])
      assertEquals(alone.keys, ['Cat', 'Dog', 'Holder'])
      assertEquals(toUnion(after.schemas.Holder).members, ['Cat', 'Dog'])
      assertEquals(after.keys, alone.keys)
    })
  }

  for (const group of ['oneOf', 'anyOf']) {
    Deno.test(`${openapi} a \`type\` next to an ${group} of one $ref: the keywords of the union stay on the reference`, () => {
      // The trap: the one member was the bare `$ref`, without `description` and `readOnly`.
      const { alone, after } = toBoth(openapi, {
        components: {
          schemas: {
            Holder: { type: 'object', description: 'the holder', readOnly: true, 'x-kind': 'one', [group]: [ref('A')] },
            A: toObject({ a: text })
          }
        }
      })

      for (const { schemas, keys, issues } of [alone, after]) {
        const holder = schemas.Holder

        assert(holder?.isRef(), 'not a reference')
        assertEquals(holder.refName, 'A')
        assertEquals(holder.siblings, {
          readOnly: true,
          description: new Present('the holder'),
          extensionFields: new Present({ 'x-kind': 'one' })
        })
        assertEquals(keys, ['A', 'Holder'])
        assertEquals(issues, [])
      }
    })

    Deno.test(`${openapi} a \`discriminator\` next to an ${group} of one $ref: the reference, and no issue`, () => {
      // The trap: the `discriminator` went to the keywords of the reference, which do not take it.
      const { alone, after } = toBoth(openapi, {
        components: {
          schemas: {
            Holder: { [group]: [ref('A')], discriminator: { propertyName: 'kind' } },
            A: { ...toObject({ kind: text }), required: ['kind'] }
          }
        }
      })

      for (const { schemas, keys, issues } of [alone, after]) {
        const holder = schemas.Holder

        assert(holder?.isRef(), 'not a reference')
        assertEquals(holder.refName, 'A')
        assertEquals(keys, ['A', 'Holder'])
        assertEquals(issues, [])
      }
    })
  }

  Deno.test(`${openapi} a union with \`type\` next to it and a member $ref that names nothing: one DANGLING_REF, and the union is removed`, () => {
    const { alone, after } = toBoth(openapi, {
      components: { schemas: { Holder: { type: 'object', oneOf: [ref('A'), ref('Missing')] }, A: toObject({ a: text }) } }
    })

    assertEquals(alone.keys, ['A'])
    assertEquals(alone.issues, ['DANGLING_REF parse:components:schemas:Holder'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, alone.issues)
  })

  Deno.test(`${openapi} a component that the parser removes: the step leaves it, and the components are the same`, () => {
    const { alone, step, after } = toBoth(openapi, {
      components: {
        schemas: {
          Broken: toObject({ bad: ref('Missing'), inner: toObject({ a: text }) }),
          Fine: toObject({ inner: toObject({ a: text }) })
        }
      }
    })

    assertEquals(step.extracted.map(({ key }) => key), ['Fine_properties_inner'])
    assertEquals(alone.keys, ['Fine', 'Fine_properties_inner'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, alone.issues)
  })

  Deno.test(`${openapi} a schema with a parse error stays in place, so the step changes no issue`, () => {
    const { alone, step, after } = toBoth(openapi, {
      paths: { '/users': { get: ok(toObject({ id: text, result: { anyOf: [] } })) } }
    })

    assertEquals(step.extracted, [])
    assertNotEquals(alone.issues, [])
    assertEquals(after.issues, alone.issues)
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a $ref with percent escapes into a moved schema gets the place that its target moves to`, () => {
    const escaped = '#/paths/~1users~1%7Bid%7D/get/responses/200/content/application~1json/schema/properties/addr'
    const { alone, step, after } = toBoth(openapi, {
      paths: {
        '/users/{id}': { get: ok(toObject({ addr: toObject({ city: text }) })) },
        '/addr': { get: ok({ $ref: escaped }) }
      }
    })

    assertEquals<unknown>(
      step.document.paths['/addr']?.get?.responses['200'],
      ok({ $ref: '#/components/schemas/GetApiUsersIdResponse/properties/addr' }).responses['200']
    )
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a $ref into a moved schema keeps a \`%\` below its target as \`%25\``, () => {
    // The trap: a `$ref` is a URI fragment, so a reader decodes a `%` in it. `100%` alone names nothing.
    const { alone, step, after } = toBoth(openapi, {
      paths: {
        '/users': { get: ok(toObject({ '100%': toObject({ city: text }) })) },
        '/rate': { get: ok({ $ref: '#/paths/~1users/get/responses/200/content/application~1json/schema/properties/100%25' }) }
      }
    })

    assertEquals<unknown>(
      step.document.paths['/rate']?.get?.responses['200'],
      ok({ $ref: '#/components/schemas/GetApiUsersResponse/properties/100%25' }).responses['200']
    )
    assertEquals(alone.issues, [])
    assertEquals(after.issues, [])
    assertEquals(after.keys, alone.keys)
  })

  Deno.test(`${openapi} a key with a \`/\`: the step writes a $ref that reads back`, () => {
    const { alone, step, after } = toBoth(openapi, {
      paths: { '/users': { get: { responses: { '404': { $ref: '#/components/responses/errors~1NotFound' } } } } },
      components: { responses: { 'errors/NotFound': { description: 'none', content: json(toObject({ message: text })) } } }
    })

    assertEquals<unknown>(step.document.components?.responses?.['errors/NotFound'], {
      description: 'none',
      content: json({ $ref: '#/components/schemas/errors~1NotFoundResponse' })
    })
    assertEquals(alone.keys, ['errors/NotFoundResponse'])
    assertEquals(after.keys, alone.keys)
    assertEquals(after.issues, [])
  })

  Deno.test(`${openapi} each kind of place has its key`, () => {
    assertEquals(toParsed(toDocument(openapi)).keys, [
      'ApiUsersIdTraceParam',
      'Base',
      'Base_properties_kind',
      'Base_properties_kind_oneOf_0',
      'CreateApiUsersId400Response',
      'CreateApiUsersIdBody',
      'CreateApiUsersIdBody2',
      'CreateApiUsersIdBodyTextCsv',
      'CreateApiUsersIdResponse',
      'GetApiUsersIdFilterParam',
      'GetApiUsersIdFilterParam_properties_by',
      'GetApiUsersIdResponse',
      'GetApiUsersIdResponseXRateHeader',
      'GetApiUsersIdResponse_items',
      'GetApiUsersIdStatusParam',
      'NotFoundResponse',
      'NotFoundResponseXWhyHeader',
      'Pet',
      // `kind` is from `Base`: the merged schema has its own components.
      'Pet_allOf_properties_kind',
      'Pet_allOf_properties_kind_oneOf_0',
      'Pet_allOf_properties_owner',
      'Pet_allOf_properties_tags',
      'Pet_allOf_properties_tags_additionalProperties',
      'RateHeader',
      'SortParam',
      'UserBody'
    ])
  })
}
