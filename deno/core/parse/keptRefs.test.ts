import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { toKeptRefs, type KeptRefs } from '@/parse/keptRefs.ts'
import { isRef } from '@/helpers/refFns.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toDeclaredTypes } from '@/parse/toDeclaredTypes.ts'
import { mergeIntersection as mergeIntersection30 } from '@/parse/v3-0/_merge-all-of/merge-intersection.ts'
import { mergeIntersection as mergeIntersection31 } from '@/parse/v3-1/_merge-all-of/merge-intersection.ts'
import { mergeIntersection as mergeIntersection32 } from '@/parse/v3-2/_merge-all-of/merge-intersection.ts'
import { mergeUnion as mergeUnion30 } from '@/parse/v3-0/_merge-all-of/merge-union.ts'
import { mergeUnion as mergeUnion31 } from '@/parse/v3-1/_merge-all-of/merge-union.ts'
import { mergeUnion as mergeUnion32 } from '@/parse/v3-2/_merge-all-of/merge-union.ts'
import { normalizeMergeMember as normalize31 } from '@/parse/v3-1/schema/normalize-schema-shape.ts'
import { normalizeMergeMember as normalize32 } from '@/parse/v3-2/schema/normalize-schema-shape.ts'

const ref = { $ref: '#/components/schemas/A' }
const text: OpenAPIV3.SchemaObject = { type: 'string' }
const object: OpenAPIV3.SchemaObject = { type: 'object', properties: { x: text } }

const toDocument = (schemas: Record<string, OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject>): OpenAPIV3.Document => ({
  openapi: '3.0.3',
  info: { title: 't', version: '1' },
  paths: {},
  components: { schemas }
})

const toArgs = () => ({
  getRef: (): OpenAPIV3.SchemaObject => {
    throw new Error('A kept ref was followed')
  },
  system: {
    allOf: 'strict' as const,
    replaced: new Set<string>(),
    keptRefs: toKeptRefs({ input: toDocument({}), documentObject: toDocument({}), setting: 'all' })
  }
})

const versions = [
  {
    version: '3.0',
    mergeIntersection: (schema: OpenAPIV3.SchemaObject) => mergeIntersection30({ schema, ...toArgs() }),
    mergeUnion: (schema: OpenAPIV3.SchemaObject, groupType: 'oneOf' | 'anyOf') => mergeUnion30({ schema, groupType, ...toArgs() })
  },
  {
    version: '3.1',
    mergeIntersection: (schema: OpenAPIV3.SchemaObject) => mergeIntersection31({ schema, normalize: normalize31, ...toArgs() }),
    mergeUnion: (schema: OpenAPIV3.SchemaObject, groupType: 'oneOf' | 'anyOf') =>
      mergeUnion31({ schema, groupType, normalize: normalize31, ...toArgs() })
  },
  {
    version: '3.2',
    mergeIntersection: (schema: OpenAPIV3.SchemaObject) => mergeIntersection32({ schema, normalize: normalize32, ...toArgs() }),
    mergeUnion: (schema: OpenAPIV3.SchemaObject, groupType: 'oneOf' | 'anyOf') =>
      mergeUnion32({ schema, groupType, normalize: normalize32, ...toArgs() })
  }
]

const other = { $ref: '#/components/schemas/B' }

for (const { version, mergeIntersection, mergeUnion } of versions) {
  const allOfCases: [string, OpenAPIV3.SchemaObject, unknown][] = [
    ['a ref and a schema', { allOf: [ref, object] }, { allOf: [ref, object] }],
    ['a schema, then a ref', { allOf: [object, ref] }, { allOf: [object, ref] }],
    ['one ref twice', { allOf: [ref, ref, object] }, { allOf: [ref, object] }],
    ['two refs', { allOf: [ref, other] }, { allOf: [ref, other] }],
    ['a nested allOf', { allOf: [{ allOf: [ref, object] }, other] }, { allOf: [ref, object, other] }],
    ['a nested allOf of one ref', { allOf: [{ allOf: [ref] }, object] }, { allOf: [ref, object] }],
    ['the wrapper\'s own keywords', { title: 't', allOf: [ref, object], 'x-a': 1 } as OpenAPIV3.SchemaObject, { title: 't', allOf: [ref, object], 'x-a': 1 }],
    ['a member with a property both give a ref', { allOf: [{ properties: { p: ref } }, { properties: { p: other } }] }, { properties: { p: { allOf: [ref, other] } } }],
    ['a null-only member', { allOf: [ref, object, { nullable: true, enum: [null] }] }, undefined]
  ]

  for (const [name, schema, expected] of allOfCases) {
    Deno.test(`${version} mergeIntersection keeps a ref without following it: ${name}`, () => {
      const merged = mergeIntersection(schema)

      if (expected !== undefined) {
        assertEquals(merged, expected)
      } else {
        assert('allOf' in merged && merged.allOf?.[0] === ref)
      }
    })
  }

  for (const groupType of ['oneOf', 'anyOf'] as const) {
    Deno.test(`${version} mergeUnion keeps a ${groupType} member ref without following it`, () => {
      assertEquals(mergeUnion({ type: 'object', [groupType]: [ref, other] }, groupType), {
        [groupType]: [{ allOf: [{ type: 'object' }, ref] }, { allOf: [{ type: 'object' }, other] }]
      })
      assertEquals(mergeUnion({ description: 'd', [groupType]: [ref, other] }, groupType), {
        description: 'd',
        [groupType]: [ref, other]
      })
      assertEquals(mergeUnion({ type: 'object', [groupType]: [{ allOf: [ref] }] }, groupType), {
        [groupType]: [{ allOf: [{ type: 'object' }, ref] }]
      })
    })
  }
}

type Schemas = Record<string, OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject>

/** The kept refs of a document of `schemas`, read as the parse reads it. */
const toKept = (schemas: Schemas, setting: 'merge' | 'cycles' | 'all' | undefined = undefined) => {
  const document = toDocument(schemas)

  return toKeptRefs({ input: document, documentObject: document, setting })
}

/** Takes each schema of `schemas`, as the parse reads a component. */
const takeEach = (kept: KeptRefs | undefined, schemas: Schemas) =>
  Object.entries(schemas).forEach(([name, schema]) => kept?.take(`#/components/schemas/${name}`, schema))

const toCycleSchemas = () => {
  const self = { $ref: '#/components/schemas/Self' }
  const toB = { $ref: '#/components/schemas/B' }
  const backToA = { $ref: '#/components/schemas/A' }
  const intoCycle = { $ref: '#/components/schemas/A' }
  const remote = { $ref: 'other.yml#/components/schemas/A' }
  const nowhere = { $ref: '#/components/schemas/Nowhere' }
  const schemas: Schemas = {
    Self: { properties: { p: self, escaped: { $ref: '#/components/schemas/Self' } } },
    A: { properties: { p: toB, q: remote, r: nowhere } },
    B: { type: 'array', items: backToA },
    C: { properties: { p: intoCycle } }
  }

  return { schemas, self, toB, backToA, intoCycle, remote, nowhere }
}

Deno.test('toKeptRefs - a self-reference, a ref on the way round and no other ref', () => {
  const { schemas, self, toB, backToA, intoCycle, remote, nowhere } = toCycleSchemas()
  const kept = toKept(schemas)

  takeEach(kept, schemas)

  assertEquals(
    [self, toB, backToA, intoCycle, remote, nowhere].map(each => kept?.has(each)),
    [true, true, true, false, false, false]
  )
  assertEquals(kept?.has({ ...self }), false)
  assertEquals(kept?.has(kept.copy(self, { ...self })), true)
  assertEquals(kept?.has(kept.copy(intoCycle, { ...intoCycle })), false)
})

// The places are found by pointer, so a new copy of an entry keeps the refs
// of the first, once it is taken, and an entry that is not taken keeps none.
Deno.test('toKeptRefs - a ref is kept by where it is written, in each copy of an entry that is taken', () => {
  const { schemas } = toCycleSchemas()
  const kept = toKept(schemas)
  const copies = [structuredClone(schemas.B), structuredClone(schemas.B)]
  const toItems = (schema: unknown) => (isPlainObject(schema) && isPlainObject(schema.items) && isRef(schema.items) ? schema.items : undefined)

  // The first copy is taken before a merge asks, so before the places are found; the second after.
  kept?.take('#/components/schemas/B', copies[0])
  assertEquals(kept?.has(ref), false)
  kept?.take('#/components/schemas/B', copies[1])

  const [first, second] = copies.map(toItems)
  const notTaken = toItems(structuredClone(schemas.B))

  assert(first !== undefined && second !== undefined && notTaken !== undefined)
  assertEquals([first, second, notTaken].map(each => kept?.has(each)), [true, true, false])
})

Deno.test('toKeptRefs - an entry taken at another pointer keeps the refs written there', () => {
  const { schemas } = toCycleSchemas()
  const kept = toKept(schemas)
  const copy = structuredClone(schemas.B)

  kept?.take('#/components/schemas/C', copy)

  assert(isPlainObject(copy) && isRef(copy.items))
  assertEquals(kept?.has(copy.items), false)
})

Deno.test('toKeptRefs - merge keeps none, all keeps each', () => {
  assertEquals(toKept({}, 'merge'), undefined)
  assertEquals(toKept({}, 'all')?.has(ref), true)
})

Deno.test('toKeptRefs - a long chain of refs does not run out of stack', () => {
  const length = 20_000
  const last = { $ref: '#/components/schemas/S0' }
  const schemas = Object.fromEntries(
    Array.from({ length }, (_, index) => [
      `S${index}`,
      { properties: { next: index === length - 1 ? last : { $ref: `#/components/schemas/S${index + 1}` } } }
    ])
  )

  const kept = toKept(schemas, 'cycles')

  takeEach(kept, schemas)
  assertEquals(kept?.has(last), true)
})

Deno.test('toDeclaredTypes - through refs, allOf and unions, and around a cycle', () => {
  const schemas: Record<string, OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject> = {
    Text: text,
    Alias: { $ref: 'Text' },
    Sub: { allOf: [{ $ref: 'Text' }, { description: 'd' }] },
    Mixed: { oneOf: [{ $ref: 'Text' }, { type: 'integer' }] },
    Open: { oneOf: [{ $ref: 'Text' }, {}] },
    Loop: { oneOf: [{ $ref: 'Loop' }, { $ref: 'Text' }] },
    Twice: { oneOf: [{ $ref: 'Sub' }, { $ref: 'Sub' }] },
    Outer: { oneOf: [{ $ref: 'Inner' }, { type: 'object' }] },
    Inner: { oneOf: [{ $ref: 'Outer' }, text] },
    Nothing: {}
  }
  const peek = ({ $ref }: OpenAPIV3.ReferenceObject): OpenAPIV3.SchemaObject | undefined => {
    const found = schemas[$ref]

    return found !== undefined && '$ref' in found ? peek(found) : found
  }
  const toTypes = (name: string) => toDeclaredTypes({ schema: { $ref: name }, peek })

  assertEquals(toTypes('Alias'), ['string'])
  assertEquals(toTypes('Sub'), ['string'])
  assertEquals(toTypes('Mixed'), ['string', 'integer'])
  assertEquals(toTypes('Open'), 'any')
  assertEquals(toTypes('Loop'), 'any')
  // `Inner` is read inside `Outer`, so its types are not known there.
  assertEquals(toDeclaredTypes({ schema: { allOf: [{ $ref: 'Outer' }, { $ref: 'Inner' }] }, peek }), 'any')
  assertEquals(toTypes('Twice'), ['string'])
  assertEquals(toTypes('Nothing'), 'any')
  assertEquals(toTypes('Nowhere'), 'any')
  assertEquals(toDeclaredTypes({ schema: { type: 'number' }, peek }), ['number', 'integer'])
})
