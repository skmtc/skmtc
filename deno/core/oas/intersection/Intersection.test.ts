import { toJsonSchema } from '@/test/toJsonSchema.ts'
import { assert, assertEquals, assertThrows } from '@std/assert'
import * as v from 'valibot'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasArray } from '@/oas/array/Array.ts'
import { OasString } from '@/oas/string/String.ts'
import { OasInteger } from '@/oas/integer/Integer.ts'
import { OasBoolean } from '@/oas/boolean/Boolean.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { OasUnknown } from '@/oas/unknown/Unknown.ts'
import { OasDiscriminator } from '@/oas/discriminator/Discriminator.ts'
import { OasMediaType } from '@/oas/mediaType/MediaType.ts'
import { toJsonContent } from '@/oas/mediaType/jsonMediaType.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import type { RefFields } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasComponents } from '@/oas/components/Components.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { collateExamples } from '@/helpers/collateExamples.ts'
import { toRefParseContextStub } from '@/test/mockParseContext.ts'
import { systemSettings } from '@/types/Settings.ts'
import type { RefName } from '@/types/RefName.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'

/** Schemas made by name, and refs that resolve to them. */
const setup = (
  make: (ref: (name: string, siblings?: Partial<RefFields<'schema'>>) => OasRef<'schema'>) => Record<string, OasSchema>
) => {
  const document = new OasDocument()
  const context = toRefParseContextStub({ type: 'oas', value: document })
  const ref = (name: string, siblings: Partial<RefFields<'schema'>> = {}) =>
    new OasRef({ ...siblings, refType: 'schema', $ref: `#/components/schemas/${name}` }, context)
  const schemas = make(ref)

  document.fields = {
    openapi: '3.0.3',
    info: new OasInfo({ ...fillers.OasInfo, title: 't', version: '1' }),
    operations: [],
    components: new OasComponents({
      schemas: Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name as RefName, schema]))
    })
  }

  return { schemas, ref }
}

/** The schema, or what a ref resolves to. */
const toResolved = (value: OasSchema | OasRef<'schema'> | undefined): OasSchema => {
  assert(value !== undefined)

  return value.isRef() ? value.resolve() : value
}

const toObject = (name: string, fields = {}) => new OasObject({ ...fillers.OasObject, properties: { [name]: new OasString(fillers.OasString) }, ...fields })

Deno.test('OasIntersection - toJsonSchema is an allOf of its members', () => {
  const { ref } = setup(() => ({}))
  const schema = new OasIntersection({
    ...fillers.OasIntersection,
    title: new Present('title'),
    description: new Present('description'),
    nullable: true,
    readOnly: true,
    members: [ref('A'), new OasString(fillers.OasString)]
  })

  const json = JSON.parse(JSON.stringify(toJsonSchema(schema, { resolve: false })))

  assertEquals(json, {
    title: 'title',
    description: 'description',
    nullable: true,
    readOnly: true,
    allOf: [{ $ref: '#/components/schemas/A' }, { type: 'string' }]
  })
})

Deno.test('OasIntersection - resolve and resolveOnce give itself, and it is no ref', () => {
  const schema = new OasIntersection({ ...fillers.OasIntersection, members: [] })

  assertEquals(schema.resolve(), schema)
  assertEquals(schema.resolveOnce(), schema)
  assertEquals(schema.isRef(), false)
  assertEquals([schema.oasType, schema.type], ['schema', 'intersection'])
})

Deno.test('OasIntersection - resolving a ref with keywords beside it copies the intersection', () => {
  const { schemas, ref } = setup(ref => ({
    A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A'), toObject('a')], description: new Present('a'), extensionFields: { 'x-a': 1 } })
  }))
  const target = schemas.A
  const copy = ref('A', {
    nullable: true,
    readOnly: true,
    writeOnly: true,
    deprecated: true,
    description: new Present('site'),
    default: new Present({}),
    example: new Present({ e: 1 }),
    extensionFields: new Present({ 'x-b': 2 })
  }).resolve()

  assert(copy.type === 'intersection' && target?.type === 'intersection')
  assert(copy !== target)
  assertEquals(copy.members, target.members)
  assertEquals([copy.nullable, copy.readOnly, copy.writeOnly, copy.deprecated], [true, true, true, true])
  assertEquals([copy.description, copy.default, copy.example], [new Present('site'), new Present({}), new Present({ e: 1 })])
  assertEquals(copy.extensionFields, { 'x-a': 1, 'x-b': 2 })
  assertEquals([target.nullable, target.description], [false, new Present('a')])
})

Deno.test('OasIntersection - the object keywords next to a ref are one more member', () => {
  const { schemas, ref } = setup(ref => ({ A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A'), toObject('a')] }) }))
  const site = ref('A', { properties: new Present({ z: new OasString(fillers.OasString) }), required: new Present(['a']) })
  const resolved = site.resolve()

  assert(resolved.type === 'intersection')
  assertEquals(resolved.members.length, 3)
  const member = resolved.members[2]
  assert(member !== undefined && !member.isRef() && member.type === 'object')
  assertEquals([Object.keys(member.properties), member.required], [['z'], ['a']])
  assertEquals(site.toSkippedSiblings(), [])
  assertEquals(site.hasValueSiblings(), true)
  assertEquals(schemas.A?.type === 'intersection' && schemas.A.members.length, 2)
})

Deno.test('OasIntersection - object keywords next to a ref that its members already say change nothing', () => {
  const { schemas, ref } = setup(ref => ({
    A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A', { required: new Present(['a']) }), ref('Base'), toObject('a', { required: ['a'] })] }),
    Base: toObject('b', { minProperties: new Present(1) })
  }))

  const unchanged: Partial<RefFields<'schema'>>[] = [
    { required: new Present(['a']) },
    { required: new Present([]) },
    { properties: new Present({}) },
    { properties: new Present({ b: new OasString(fillers.OasString) }) },
    { minProperties: new Present(1) }
  ]

  unchanged.forEach(siblings => {
    assertEquals(ref('A', siblings).hasValueSiblings(), false, JSON.stringify(siblings))
    assert(ref('A', siblings).resolve() === schemas.A)
  })

  const described = ref('A', { required: new Present(['a']), description: new Present('d') }).resolve()

  assert(described.type === 'intersection')
  assertEquals(described.members.length, 3)
  assertEquals(ref('A', { required: new Present(['b']) }).hasValueSiblings(), true)
  assertEquals(ref('A', { properties: new Present({ b: new OasArray({ ...fillers.OasArray, items: new OasString(fillers.OasString) }) }) }).hasValueSiblings(), true)
  assertEquals(ref('A', { minProperties: new Present(2) }).hasValueSiblings(), true)
  assertEquals(ref('A', { additionalProperties: new Present(false) }).hasValueSiblings(), true)
})

Deno.test('OasIntersection - a type next to a ref to a union of many subtypes that allOf it is checked at once', () => {
  const names = Array.from({ length: 40 }, (_, index) => `S${index}`)
  const { ref } = setup(ref => ({
    Details: new OasUnion({ ...fillers.OasUnion, members: names.map(name => ref(name)) }),
    ...Object.fromEntries(names.map(name => [name, new OasIntersection({ ...fillers.OasIntersection, members: [ref('Details'), toObject(name)] })]))
  }))
  const start = performance.now()

  assertEquals(ref('Details', { _type: new Present('object') }).toSkippedSiblings(), [])
  assertEquals(ref('Details', { _type: new Present('string') }).toSkippedSiblings(), ['type'])
  assert(performance.now() - start < 1000)
})

Deno.test('OasIntersection - a type next to a ref to a union that lists a subtype and then its base agrees', () => {
  const { ref } = setup(ref => ({
    Details: new OasUnion({ ...fillers.OasUnion, members: [ref('S0'), ref('S1')] }),
    S0: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Details'), toObject('a')] }),
    S1: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Details'), toObject('b')] }),
    // `Details` is first read inside `S0`, where `S0` is not known to agree.
    Both: new OasUnion({ ...fillers.OasUnion, members: [ref('S0'), ref('Details')] }),
    Loop: new OasUnion({ ...fillers.OasUnion, members: [ref('Loop'), ref('S0')] })
  }))

  assertEquals(ref('Both', { _type: new Present('object') }).toSkippedSiblings(), [])
  assertEquals(ref('Both', { _type: new Present('string') }).toSkippedSiblings(), ['type'])
  assertEquals(ref('Loop', { _type: new Present('object') }).toSkippedSiblings(), ['type'])
})

Deno.test('OasIntersection - traverse tries each member that has the segment', () => {
  const { schemas } = setup(ref => ({
    MetaX: toObject('x'),
    MetaY: toObject('y'),
    Base: new OasObject({ ...fillers.OasObject, properties: { meta: ref('MetaX') } }),
    Sub: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Base'), new OasObject({ ...fillers.OasObject, properties: { meta: ref('MetaY') } })] })
  }))

  assertEquals(schemas.Sub?.traverse(['meta', 'x']).type, 'string')
  assertEquals(schemas.Sub?.traverse(['meta', 'y']).type, 'string')
  assertThrows(() => schemas.Sub?.traverse(['meta', 'z']), Error, '(available: y)')
})

Deno.test('OasIntersection - an example counts an intersection and its base as one level', () => {
  const length = 5
  const { schemas } = setup(ref =>
    Object.fromEntries(
      Array.from({ length }, (_, index) => [
        [`B${index}`, new OasObject({ ...fillers.OasObject, properties: { next: ref(`S${(index + 1) % length}`) } })],
        [
          `S${index}`,
          new OasIntersection({
            ...fillers.OasIntersection,
            members: [ref(`B${index}`), new OasObject({ ...fillers.OasObject, properties: { v: new OasString({ ...fillers.OasString, example: new Present(`${index}`) }) } })]
          })
        ]
      ]).flatMap(([base, sub]) => [base, sub])
    )
  )

  // Five refs of two levels each, and the leaf: 15 from 4.
  assertEquals(collateExamples({ objectSchema: schemas.S0, depth: 4 }), new Present({
    v: '0',
    next: { v: '1', next: { v: '2', next: { v: '3', next: { v: '4', next: { v: '0' } } } } }
  }))
})

Deno.test('OasIntersection - a clone keeps its not, its externalDocs and its trail', () => {
  const schema = new OasIntersection({ ...fillers.OasIntersection, members: [] })
  schema.not = new Present(new OasUnknown(fillers.OasUnknown))
  const copy = schema.clone()

  assertEquals(copy.not, schema.not)
  assertEquals(copy.stackTrail, schema.stackTrail)
})

Deno.test('OasIntersection - isReadOnly and isWriteOnly look at every member, and end in a cycle', () => {
  const { schemas } = setup(ref => ({
    Plain: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Plain'), ref('Missing'), toObject('a')] }),
    Own: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Plain')], readOnly: true, writeOnly: true }),
    OnRef: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Plain', { readOnly: true, writeOnly: true })] }),
    OnTarget: new OasIntersection({ ...fillers.OasIntersection, members: [ref('OnTarget'), ref('Read')] }),
    Nested: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Own')] }),
    Read: new OasObject({ ...fillers.OasObject, readOnly: true, writeOnly: true })
  }))

  for (const [name, expected] of Object.entries({ Plain: false, Own: true, OnRef: true, OnTarget: true, Nested: true })) {
    assertEquals(schemas[name]?.isReadOnly(), expected, name)
    assertEquals(schemas[name]?.isWriteOnly(), expected, name)
  }
})

Deno.test('OasIntersection - traverse reads a segment as the last member that takes it', () => {
  const { schemas } = setup(ref => ({
    A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A'), ref('Base'), toObject('own')] }),
    Empty: new OasObject(fillers.OasObject),
    Base: new OasObject({ ...fillers.OasObject, properties: { base: new OasString(fillers.OasString), own: ref('Empty') } }),
    List: new OasIntersection({ ...fillers.OasIntersection, members: [new OasUnknown(fillers.OasUnknown), new OasArray({ ...fillers.OasArray, items: new OasString(fillers.OasString) })] }),
    Choice: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Choice'), new OasUnion({ ...fillers.OasUnion, members: [ref('Base'), ref('List')] })] })
  }))

  assertEquals(schemas.A?.traverse(['base']).type, 'string')
  assertEquals(schemas.A?.traverse(['own']).type, 'string')
  assertEquals(schemas.List?.traverse(['items']).type, 'string')
  assertEquals(toResolved(schemas.Choice?.traverse(['$Base', 'own'])).type, 'object')
  assertEquals(schemas.Choice?.traverse(['[0]', 'base']).type, 'string')
  assertThrows(() => schemas.A?.traverse(['missing']), Error, '"missing" does not match a member of the intersection')
})

Deno.test('OasIntersection - the keywords next to a reference that it does not take are named', () => {
  const { ref } = setup(ref => ({
    A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A'), toObject('a')] }),
    Any: new OasIntersection({ ...fillers.OasIntersection, members: [ref('Any'), new OasUnknown(fillers.OasUnknown)] })
  }))

  assertEquals(ref('A', { _type: new Present('object'), description: new Present('d'), deprecated: true, default: new Present(1), minLength: new Present(1) }).toSkippedSiblings(), ['minLength'])
  assertEquals(ref('A', { _type: new Present('string') }).toSkippedSiblings(), ['type'])
  assertEquals(ref('Any', { _type: new Present('object') }).toSkippedSiblings(), ['type'])
})

Deno.test('OasIntersection - an example of it joins the examples of its members', () => {
  const { schemas } = setup(ref => ({
    A: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A'), ref('Base'), new OasObject({ ...fillers.OasObject, properties: { a: new OasString({ ...fillers.OasString, example: new Present('a') }) } })] }),
    Base: new OasObject({ ...fillers.OasObject, properties: { b: new OasString({ ...fillers.OasString, example: new Present('b') }) } }),
    Text: new OasIntersection({ ...fillers.OasIntersection, members: [new OasUnknown(fillers.OasUnknown), new OasString({ ...fillers.OasString, example: new Present('text') })] }),
    Own: new OasIntersection({ ...fillers.OasIntersection, members: [ref('A')], example: new Present('own') }),
    None: new OasIntersection({ ...fillers.OasIntersection, members: [ref('None')] })
  }))
  const toExample = (name: string) => collateExamples({ objectSchema: schemas[name], depth: 0 })

  assertEquals(toExample('A'), new Present({ a: 'a', b: 'b' }))
  assertEquals(toExample('Text'), new Present('text'))
  assertEquals(toExample('Own'), new Present('own'))
  assertEquals(toExample('None'), nothing)
})

Deno.test('OasIntersection - an example of it keeps a member example that is falsy', () => {
  const object = new OasObject({ ...fillers.OasObject, properties: { a: new OasString({ ...fillers.OasString, example: new Present('a') }) } })
  const { schemas } = setup(() => ({
    Zero: new OasIntersection({ ...fillers.OasIntersection, members: [new OasUnknown(fillers.OasUnknown), new OasInteger({ ...fillers.OasInteger, example: new Present(0) })] }),
    False: new OasIntersection({ ...fillers.OasIntersection, members: [new OasUnknown(fillers.OasUnknown), new OasBoolean({ ...fillers.OasBoolean, example: new Present(false) })] }),
    Empty: new OasIntersection({ ...fillers.OasIntersection, members: [new OasUnknown(fillers.OasUnknown), new OasString({ ...fillers.OasString, example: new Present('') })] }),
    // Not every example is an object, so the first example is the example.
    ZeroFirst: new OasIntersection({ ...fillers.OasIntersection, members: [new OasInteger({ ...fillers.OasInteger, example: new Present(0) }), object] })
  }))
  const toExample = (name: string) => collateExamples({ objectSchema: schemas[name], depth: 0 })

  assertEquals(toExample('Zero'), new Present(0))
  assertEquals(toExample('False'), new Present(false))
  assertEquals(toExample('Empty'), new Present(''))
  assertEquals(toExample('ZeroFirst'), new Present(0))
})

Deno.test('OasIntersection - a body under any media type can be one', () => {
  const { ref } = setup(() => ({ Body: new OasIntersection({ ...fillers.OasIntersection, members: [] }) }))
  const schema = ref('Body')

  assertEquals(
    toJsonContent({ '*/*': new OasMediaType({ ...fillers.OasMediaType, mediaType: '*/*', schema: new Present(schema) }) }),
    new Present({ mediaType: '*/*', contentType: 'application/json', schema: new Present(schema) })
  )
})

Deno.test('OasIntersection - a union with one as a member is not discriminable', () => {
  const { ref } = setup(() => ({
    Kind: new OasIntersection({
      ...fillers.OasIntersection,
      members: [new OasObject({ ...fillers.OasObject, properties: { kind: new OasString({ ...fillers.OasString, enums: new Present(['a']) }) }, required: ['kind'] })]
    })
  }))
  const union = new OasUnion({
    ...fillers.OasUnion,
    discriminator: new Present(new OasDiscriminator({ ...fillers.OasDiscriminator, propertyName: 'kind' })),
    members: [ref('Kind')]
  })

  assertEquals(union.isDiscriminable(), false)
})

Deno.test('parse.intersections - takes merge, cycles and all', () => {
  ;['merge', 'cycles', 'all', undefined].forEach(intersections => assert(v.is(systemSettings, { intersections })))
  assertEquals(v.is(systemSettings, { intersections: 'none' }), false)
})
