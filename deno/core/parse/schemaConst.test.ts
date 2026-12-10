/**
 * A schema's `const` (JSON Schema 2020-12, OpenAPI 3.1 and 3.2): the parser
 * keeps it in `const`, next to the one-value `enums` it gives (#701). 3.0 has
 * no `const`.
 */

import { assert, assertEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { mergeSiblingKeywords } from '@/oas/schema/siblings.ts'
import type { RefName } from '@/types/RefName.ts'
import {
  normalizeMergeMember as normalizeMemberV31,
  normalizeSchemaShape as normalizeV31
} from '@/parse/v3-1/schema/normalize-schema-shape.ts'
import {
  normalizeMergeMember as normalizeMemberV32,
  normalizeSchemaShape as normalizeV32
} from '@/parse/v3-2/schema/normalize-schema-shape.ts'
import { mergeIntersection as mergeIntersectionV31 } from '@/parse/v3-1/_merge-all-of/merge-intersection.ts'
import { mergeIntersection as mergeIntersectionV32 } from '@/parse/v3-2/_merge-all-of/merge-intersection.ts'

const schemas = {
  String: { type: 'string', const: 'a' },
  Integer: { type: 'integer', const: 5 },
  Number: { type: 'number', const: 1.5 },
  Boolean: { type: 'boolean', const: true },
  Object: { type: 'object', const: { a: 1 } },
  Array: { type: 'array', items: { type: 'integer' }, const: [1] },
  UntypedString: { const: 'a' },
  UntypedInteger: { const: 5 },
  UntypedNumber: { const: 1.5 },
  UntypedBoolean: { const: true },
  UntypedNull: { const: null },
  UntypedObject: { const: { a: 1 } },
  UntypedArray: { const: [1] },
  NullType: { type: 'null', const: null },
  NullableString: { type: ['string', 'null'], const: 'a' },
  NullableNull: { type: ['string', 'null'], const: null },
  NotNullable: { type: 'string', const: null },
  ConstAndEnum: { type: 'string', const: 'a', enum: ['a', 'b'] },
  AllOfConst: { allOf: [{ type: 'string' }, { const: 'z' }] },
  AllOfEqual: { allOf: [{ const: 'a' }, { const: 'a' }] },
  AllOfConflict: { allOf: [{ const: 'a' }, { const: 'b' }] },
  Plain: { type: 'string' },
  Site: {
    type: 'object',
    properties: {
      bare: { $ref: '#/components/schemas/Plain', const: 'x' },
      wrapped: { allOf: [{ $ref: '#/components/schemas/Plain' }], const: 'y' }
    }
  },
  Cat: { type: 'object', required: ['kind'], properties: { kind: { type: 'string', const: 'cat' } } },
  Dog: { type: 'object', required: ['kind'], properties: { kind: { type: 'string', const: 'dog' } } },
  Pet: {
    oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
    discriminator: { propertyName: 'kind' }
  }
}

const toDocument = (openapi: string, components: Record<string, unknown>) =>
  ({
    openapi,
    info: { title: 'Schema const', version: '1' },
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

  const find = (name: string): OasSchema | OasRef<'schema'> | undefined => parsedSchemas[name as RefName]

  const get = (name: string): OasSchema | OasRef<'schema'> => {
    const schema = find(name)
    assert(schema !== undefined, `${name} did not parse`)

    return schema
  }

  const issuesAt = (name: string) =>
    context.issues.filter(issue => issue.location.split(':').includes(name)).map(issue => issue.type)

  return { find, get, issuesAt }
}

/** The type, `const` and `enums` of a schema that is not a reference. */
const toConstFields = (schema: OasSchema | OasRef<'schema'>) => {
  assert(!schema.isRef(), 'expected a schema, got a reference')

  return {
    type: schema.type,
    const: 'const' in schema ? schema.const : undefined,
    enums: 'enums' in schema ? schema.enums : undefined
  }
}

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi}: a typed const keeps const and the one-value enums`, () => {
    const { get } = parseDocument(openapi)

    assertEquals(toConstFields(get('String')), { type: 'string', const: new Present('a'), enums: new Present(['a']) })
    assertEquals(toConstFields(get('Integer')), { type: 'integer', const: new Present(5), enums: new Present([5]) })
    assertEquals(toConstFields(get('Number')), { type: 'number', const: new Present(1.5), enums: new Present([1.5]) })
    assertEquals(toConstFields(get('Boolean')), { type: 'boolean', const: new Present(true), enums: new Present([true]) })
    assertEquals(toConstFields(get('Object')), {
      type: 'object',
      const: new Present({ a: 1 }),
      enums: new Present([{ a: 1 }])
    })
    assertEquals(toConstFields(get('Array')), { type: 'array', const: new Present([1]), enums: new Present([[1]]) })
  })

  Deno.test(`${openapi}: an untyped const gives the leaf of its value, with const set`, () => {
    const { get } = parseDocument(openapi)

    assertEquals(toConstFields(get('UntypedString')), { type: 'string', const: new Present('a'), enums: new Present(['a']) })
    assertEquals(toConstFields(get('UntypedInteger')), { type: 'integer', const: new Present(5), enums: new Present([5]) })
    assertEquals(toConstFields(get('UntypedNumber')), { type: 'number', const: new Present(1.5), enums: new Present([1.5]) })
    assertEquals(toConstFields(get('UntypedBoolean')), { type: 'boolean', const: new Present(true), enums: new Present([true]) })
  })

  Deno.test(`${openapi}: an untyped null, object or array const gives an OasUnknown with const set`, () => {
    const { get } = parseDocument(openapi)

    assertEquals(toConstFields(get('UntypedNull')), { type: 'unknown', const: new Present(null), enums: undefined })
    assertEquals(toConstFields(get('UntypedObject')), { type: 'unknown', const: new Present({ a: 1 }), enums: undefined })
    assertEquals(toConstFields(get('UntypedArray')), { type: 'unknown', const: new Present([1]), enums: undefined })
    assertEquals(toConstFields(get('NullType')), { type: 'unknown', const: new Present(null), enums: undefined })
  })

  Deno.test(`${openapi}: an untyped const gives no unexpected property and no missing type`, () => {
    const { issuesAt } = parseDocument(openapi)
    const names = ['UntypedString', 'UntypedInteger', 'UntypedNumber', 'UntypedBoolean', 'UntypedNull', 'UntypedObject', 'UntypedArray', 'NullType']

    names.forEach(name => assertEquals(issuesAt(name), [], name))
  })

  Deno.test(`${openapi}: a nullable string keeps a string or a null const`, () => {
    const { get } = parseDocument(openapi)
    const string = get('NullableString')
    const nullValue = get('NullableNull')

    assert(string.type === 'string' && nullValue.type === 'string')
    assertEquals(string.nullable, true)
    assertEquals(string.const, new Present('a'))
    assertEquals(nullValue.nullable, true)
    assertEquals(nullValue.const, new Present(null))
    assertEquals(nullValue.enums, new Present([null]))
  })

  Deno.test(`${openapi}: a null const on a schema that is not nullable is removed, as the enum is`, () => {
    const { get, issuesAt } = parseDocument(openapi)

    assertEquals(toConstFields(get('NotNullable')), { type: 'string', const: nothing, enums: nothing })
    assertEquals(issuesAt('NotNullable'), ['INVALID_ENUM'])
  })

  Deno.test(`${openapi}: a const wins over the enum next to it`, () => {
    const { get } = parseDocument(openapi)

    assertEquals(toConstFields(get('ConstAndEnum')), { type: 'string', const: new Present('a'), enums: new Present(['a']) })
  })

  Deno.test(`${openapi}: a resolved $ref with a const next to it has that const`, () => {
    const { get, issuesAt } = parseDocument(openapi)
    const site = get('Site')

    assert(site.type === 'object')

    const { bare, wrapped } = site.properties

    assert(bare !== undefined && bare.isRef())
    assertEquals(bare.const, 'x')
    assertEquals(toConstFields(bare.resolve()), { type: 'string', const: new Present('x'), enums: new Present(['x']) })

    assert(wrapped !== undefined && wrapped.isRef())
    assertEquals(toConstFields(wrapped.resolve()), { type: 'string', const: new Present('y'), enums: new Present(['y']) })
    assertEquals(issuesAt('Site'), [])
  })

  Deno.test(`${openapi}: an allOf carries const, equal consts merge and different ones conflict`, () => {
    const { get, find, issuesAt } = parseDocument(openapi)

    assertEquals(toConstFields(get('AllOfConst')), { type: 'string', const: new Present('z'), enums: new Present(['z']) })
    assertEquals(toConstFields(get('AllOfEqual')), { type: 'string', const: new Present('a'), enums: new Present(['a']) })
    assertEquals(find('AllOfConflict'), undefined)
    assertEquals(issuesAt('AllOfConflict'), ['INVALID_SCHEMA'])
  })

  Deno.test(`${openapi}: a property with a const stays inline, and a union tagged by const is discriminable`, () => {
    const { get } = parseDocument(openapi)
    const cat = get('Cat')
    const pet = get('Pet')

    assert(cat.type === 'object')

    const kind = cat.properties.kind

    assert(kind !== undefined && kind.type === 'string')
    assertEquals(kind.const, new Present('cat'))
    assertEquals(kind.enums, new Present(['cat']))

    assert(pet.type === 'union')
    assert(pet.isDiscriminable())
  })
}

for (const [openapi, normalize] of [['3.1.0', normalizeV31], ['3.2.0', normalizeV32]] as const) {
  Deno.test(`${openapi}: normalizing a const with its matching enum gives the same object`, () => {
    const once = normalize({ type: 'string', enum: ['a', 'b'], ...{ const: 'a' } })

    assertEquals<unknown>(once, { type: 'string', enum: ['a'], const: 'a' })
    assertStrictEquals(normalize(once), once)
  })
}

const mergers = [
  ['3.1.0', mergeIntersectionV31, normalizeMemberV31],
  ['3.2.0', mergeIntersectionV32, normalizeMemberV32]
] as const

for (const [openapi, mergeIntersection, normalize] of mergers) {
  Deno.test(`${openapi}: under latestWins, a later enum replaces an earlier const with its enum`, () => {
    const system = { allOf: 'latestWins' as const, replaced: new Set<string>() }
    const schema: OpenAPIV3.SchemaObject = {
      allOf: [{ type: 'string', ...{ const: 'a' } }, { type: 'string', enum: ['b', 'c'] }]
    }

    assertEquals(mergeIntersection({ schema, getRef: () => ({}), normalize, system }), { type: 'string', enum: ['b', 'c'] })
    assertEquals(system.replaced, new Set(['enum', 'const']))
  })
}

Deno.test('a reference copied with what another site adds takes that site\'s const, null too', () => {
  assertEquals(mergeSiblingKeywords({ const: 'a' }, { const: null }).const, null)
  assertEquals(mergeSiblingKeywords({ const: 'a' }, {}).const, 'a')
})

Deno.test('3.0.3: a one-value enum has no const, and const is still an unexpected property', () => {
  const { get, issuesAt } = parseDocument('3.0.3', {
    Enum: { type: 'string', enum: ['a'] },
    Const: { type: 'string', const: 'a' }
  })

  assertEquals(toConstFields(get('Enum')), { type: 'string', const: nothing, enums: new Present(['a']) })
  assertEquals(toConstFields(get('Const')), { type: 'string', const: nothing, enums: nothing })
  assertEquals(issuesAt('Const'), ['UNEXPECTED_PROPERTY'])
})
