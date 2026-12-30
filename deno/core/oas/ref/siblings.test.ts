import { nothing, Present } from '@/dsl/Nothing.ts'
import { assertEquals, assertStrictEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasObject } from '@/oas/object/Object.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef, RefFields } from '@/oas/ref/Ref.ts'
import type { CustomValue } from '@/dsl/CustomValue.ts'
import type { RefName } from '@/types/RefName.ts'
import { OasString } from '@/oas/string/String.ts'
import { toSchemaRefs } from '@/test/toSchemaRefs.ts'
import { fillers } from '@/testing/mod.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const document = {
  openapi: '3.0.3',
  info: { title: 'Siblings', version: '1' },
  paths: {},
  components: {
    schemas: {
      Name: { type: 'string', description: 'A name.' },
      Short: { allOf: [ref('Name')], maxLength: 10 },
      Tags: { type: 'array', items: { type: 'string' } },
      Base: { type: 'object', required: ['a'], properties: { a: { type: 'string' } } },
      Pet: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
      Node: {
        type: 'object',
        properties: {
          // A self-reference with keywords next to it: parsing must end.
          next: { allOf: [ref('Node')], description: 'The next node.', deprecated: true }
        }
      },
      Site: {
        type: 'object',
        properties: {
          title: {
            allOf: [ref('Name')],
            minLength: 3,
            description: 'The title.',
            'x-fern-property-name': 'heading'
          },
          tags: { allOf: [ref('Tags')], minItems: 1 },
          base: { allOf: [ref('Base')], required: ['b'], properties: { b: { type: 'integer' } } },
          pet: { allOf: [ref('Pet')], description: 'A pet.' },
          short: { allOf: [ref('Short')], minLength: 2 },
          plain: ref('Name'),
          flagged: { allOf: [ref('Name')], nullable: true },
          nick: { allOf: [ref('Name')], nullable: true, readOnly: true, maxLength: 5 },
          letter: { allOf: [ref('Letter')], minLength: 1 },
          longTags: { allOf: [ref('Tags')], minLength: 3 },
          typed: { allOf: [ref('Name')], type: 'integer', minimum: 1 },
          wrongExample: { allOf: [ref('Name')], example: 5, description: 'Still described.' },
          sameType: { allOf: [ref('Name')], type: 'string', minLength: 4 },
          extra: { allOf: [ref('Name')], items: { type: 'string' } },
          // Every member of Animal is an object, so `type: object` agrees.
          animal: { allOf: [ref('Animal')], type: 'object', description: 'An animal.' },
          // Pet has a string member and an integer one, so `type: string` does not.
          narrowPet: { allOf: [ref('Pet')], type: 'string' },
          // A keyword next to the reference is itself a reference with a keyword.
          ownedPet: {
            allOf: [ref('OwnedPet')],
            properties: { owner: { allOf: [ref('Person')], nullable: true } }
          }
        }
      },
      Person: { type: 'object', properties: { name: { type: 'string' } } },
      OwnedPet: { type: 'object', properties: { owner: ref('Person') } },
      // No `type`: the parser reads an `enum` of strings as a string.
      Letter: { enum: ['a', 'b'] },
      Cat: { type: 'object', properties: { purrs: { type: 'boolean' } } },
      Animal: {
        oneOf: [ref('Cat'), { type: 'object', properties: { barks: { type: 'boolean' } } }]
      }
    }
  }
} as OpenAPIV3.Document

const parse = () => {
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  const schemas = parsed.type === 'oas' ? parsed.value.components?.schemas : undefined
  const toObject = (name: string): OasObject => {
    const schema = schemas?.[name as RefName]

    if (!(schema instanceof OasObject) || !schema.properties) {
      throw new Error(`${name} did not parse to an object`)
    }

    return schema
  }

  return {
    site: toObject('Site').properties ?? {},
    node: toObject('Node'),
    issues: context.issues,
    schemas
  }
}

/** The schema at a property's site. */
const atSite = (property: OasSchema | OasRef<'schema'> | CustomValue | undefined): OasSchema => {
  if (property === undefined || !property.isRef()) {
    throw new Error('expected a reference')
  }

  return property.resolve()
}

Deno.test('resolve() applies the keywords next to a reference to a copy of the target', () => {
  const { site } = parse()
  const title = atSite(site.title)

  assertEquals(title.type, 'string')
  assertEquals(title.type === 'string' ? title.minLength : undefined, new Present(3))
  assertEquals(title.description, new Present('The title.'))
  assertEquals(title.extensionFields?.['x-fern-property-name'], 'heading')

  // resolveOnce() applies no siblings: it is one step along the chain.
  const once = site.title?.isRef() ? site.title.resolveOnce() : undefined
  assertEquals(once?.type === 'string' ? once.minLength : 'not a string', nothing)

  // The trap: the shared Name is not changed by one site's keywords.
  const name = atSite(site.plain)
  assertEquals(name.type === 'string' ? [name.minLength, name.description] : [], [
    nothing,
    new Present('A name.')
  ])
})

Deno.test(
  'object keywords add properties and required names; array keywords keep the items',
  () => {
    const { site } = parse()
    const base = atSite(site.base)
    const tags = atSite(site.tags)

    assertEquals(base.type === 'object' ? Object.keys(base.properties ?? {}) : [], ['a', 'b'])
    assertEquals(base.type === 'object' ? base.required : [], ['a', 'b'])
    assertEquals(tags.type === 'array' ? [tags.minItems, tags.items.type] : [], [new Present(1), 'string'])
  }
)

Deno.test('keywords next to a union, and along a chain of references, apply too', () => {
  const { site } = parse()
  const pet = atSite(site.pet)
  const short = atSite(site.short)

  assertEquals([pet.type, pet.description], ['union', new Present('A pet.')])
  // Short is itself Name with maxLength 10; this site adds minLength 2.
  assertEquals(short.type === 'string' ? [short.minLength, short.maxLength] : [], [new Present(2), new Present(10)])
})

Deno.test(
  'a self-reference with keywords parses, and its copy shares the target properties',
  () => {
    const { node } = parse()
    const next = node.properties?.next
    const copy = atSite(next)

    assertEquals(copy.description, new Present('The next node.'))
    assertEquals(copy.type === 'object' ? copy.deprecated : undefined, true)
    // No new reference is made, so following it again ends where it began.
    assertStrictEquals(copy.type === 'object' ? copy.properties?.next : undefined, next)
  }
)

Deno.test('a reference with nothing next to it resolves to the shared instance itself', () => {
  const { site } = parse()

  assertStrictEquals(atSite(site.plain), site.plain?.resolve())
})

Deno.test('a use-site flag alone is a sibling: the reference resolves to a copy with it', () => {
  const { site } = parse()
  const flagged = site.flagged
  const copy = atSite(flagged)

  assertEquals(flagged?.isRef() ? flagged.hasSiblings() : undefined, true)
  assertEquals(copy.type === 'string' ? [copy.nullable, copy.description] : [], [true, new Present('A name.')])
  // The trap: the shared Name does not become nullable.
  assertEquals(atSite(site.plain).nullable, false)
  // `nullable` changes values, but a reference renders it by name (`name.nullable()`).
  assertEquals(flagged?.isRef() ? flagged.hasValueSiblings() : undefined, false)
})

Deno.test(
  "OasRef.clone(ref) merges another site's keywords over its own, and points at the same target",
  () => {
    const { site, schemas } = parse()
    // Short is `{ allOf: [Name], maxLength: 10 }`; the site adds minLength 2.
    const short = schemas?.['Short' as RefName]
    const at = site.short

    if (!short?.isRef() || !at?.isRef() || !at.isSchemaRef()) {
      throw new Error('expected references')
    }

    const copy = short.clone(at)

    assertEquals([copy.refName, copy.minLength, copy.maxLength], ['Name', new Present(2), new Present(10)])
    const resolved = copy.resolve()
    assertEquals(
      resolved.type === 'string' ? [resolved.minLength, resolved.maxLength] : [],
      [new Present(2), new Present(10)]
    )
    // The trap: Short keeps only its own keyword.
    assertEquals([short.minLength, short.maxLength], [nothing, new Present(10)])
  }
)

Deno.test('clone(ref) carries the use-site flags onto the copy at a site with keywords', () => {
  const { site } = parse()
  const nick = atSite(site.nick)

  assertEquals(nick.type === 'string' ? [nick.maxLength, nick.nullable, nick.isReadOnly()] : [], [
    new Present(5),
    true,
    true
  ])

  // The trap: the shared Name is neither nullable nor read-only.
  const name = atSite(site.plain)
  assertEquals(name.type === 'string' ? [name.nullable, name.isReadOnly()] : [], [false, false])
})

Deno.test('keywords apply to a target the parser types without a `type` keyword', () => {
  // Parsing the keywords used to need the target's `type` from the document,
  // so an `enum` with no `type` lost the `minLength` next to it.
  const { site } = parse()
  const letter = atSite(site.letter)

  assertEquals(letter.type === 'string' ? [letter.minLength, letter.enums] : [], [new Present(1), new Present(['a', 'b'])])
})

Deno.test('toSkippedSiblings() names what clone leaves out, and the copy goes without it', () => {
  const { site } = parse()
  const skipped = (name: string): string[] => {
    const property = site[name]

    return property?.isRef() ? property.toSkippedSiblings() : ['not a reference']
  }

  assertEquals(skipped('longTags'), ['minLength'])
  assertEquals(skipped('typed'), ['type', 'minimum'])
  assertEquals(skipped('wrongExample'), ['example'])
  assertEquals(skipped('sameType'), [])
  assertEquals(skipped('animal'), [])
  assertEquals(skipped('narrowPet'), ['type'])
  assertEquals(skipped('title'), [])
  assertEquals(skipped('plain'), [])

  const longTags = atSite(site.longTags)
  const wrongExample = atSite(site.wrongExample)

  assertEquals('minLength' in longTags, false)
  assertEquals([wrongExample.example, wrongExample.description], [nothing, new Present('Still described.')])
})

Deno.test(
  'a reference next to a reference keeps its own keywords: a nullable owner is a change',
  () => {
    const { site, schemas } = parse()
    const ownedPet = atSite(site.ownedPet)
    const owner = ownedPet.type === 'object' ? ownedPet.properties?.owner : undefined

    assertEquals(ownedPet === schemas?.['OwnedPet' as RefName], false)
    assertEquals(owner?.isRef() ? owner.nullable : 'not a reference', true)
    assertEquals(
      site.ownedPet?.isRef() ? site.ownedPet.hasValueSiblings() : 'not a reference',
      true
    )
  }
)

Deno.test('hasValueSiblings() counts only the keywords the target takes', () => {
  const { site } = parse()
  const changes = (name: string): boolean => {
    const property = site[name]

    return property?.isRef() === true && property.hasValueSiblings()
  }

  assertEquals(changes('title'), true)
  assertEquals(changes('sameType'), true)
  // `minLength` next to an array changes nothing: an array is not a string.
  assertEquals(changes('longTags'), false)
  assertEquals(changes('pet'), false)
  assertEquals(changes('plain'), false)
})

Deno.test('a keyword no schema has next to a reference is reported while parsing', () => {
  const { site, issues } = parse()
  const extra = site.extra

  assertEquals(
    issues.filter(issue => issue.location.includes('extra')).map(issue => issue.message),
    ["Unexpected property 'items' in 'schema:siblings'"]
  )
  // Nothing else is next to it, so the reference resolves to the shared Name.
  assertStrictEquals(atSite(extra), site.plain?.resolve())
})

const badValues = {
  openapi: '3.0.3',
  info: { title: 'Bad siblings', version: '1' },
  paths: {},
  components: {
    schemas: {
      Name: { type: 'string' },
      Base: { type: 'object', required: ['a'], properties: { a: { type: 'string' } } },
      Site: {
        type: 'object',
        properties: {
          // Values the type parsers refuse: a string length, and `required` as one name.
          badLength: { allOf: [ref('Name')], maxLength: '10' },
          badRequired: { allOf: [ref('Base')], required: 'id', minProperties: 1 }
        }
      }
    }
  }
  // Values of the wrong type are not in the OpenAPI types.
} as unknown as OpenAPIV3.Document

Deno.test(
  'a keyword next to a reference with a value of the wrong type is left out and reported',
  () => {
    const context = new ParseContext({
      input: { type: 'oas', value: badValues },
      logger: new log.Logger('test', 'ERROR'),
      silent: true
    })
    const parsed = context.parse(new StackTrail(['TEST']))
    const schemas = parsed.type === 'oas' ? parsed.value.components?.schemas : undefined
    const siteSchema = schemas?.['Site' as RefName]
    const site = siteSchema?.type === 'object' ? (siteSchema.properties ?? {}) : {}
    const issues = context.issues
    const badLength = atSite(site.badLength)
    const badRequired = atSite(site.badRequired)

    // The trap: `.max("10")`, and `required: ['i', 'd']` from spreading the string.
    assertEquals(badLength.type === 'string' ? badLength.maxLength : 'not a string', nothing)
    assertEquals(
      badRequired.type === 'object'
        ? [badRequired.required, badRequired.minProperties]
        : 'not an object',
      [['a'], new Present(1)]
    )
    assertEquals(
      issues
        .filter(
          ({ location }) => location.includes('badLength') || location.includes('badRequired')
        )
        .map(({ type, level, message }) => [type, level, message]),
      [
        [
          'INVALID_SCHEMA',
          'warning',
          'Removed invalid maxLength next to a reference: Invalid type: Expected number but received "10"'
        ],
        [
          'INVALID_SCHEMA',
          'warning',
          'Removed invalid required next to a reference: Invalid type: Expected Array but received "id"'
        ]
      ]
    )
  }
)

const document31 = {
  openapi: '3.1.0',
  info: { title: 'Siblings 3.1', version: '1' },
  paths: {},
  components: {
    schemas: {
      MaybeName: { type: ['string', 'null'] },
      Site: { type: 'object', properties: { maybe: { allOf: [ref('MaybeName')], minLength: 3 } } }
    }
  }
  // A 3.1 type list is not in the 3.0 types, as in ParseContext.dialect.test.ts.
} as unknown as OpenAPIV3.Document

Deno.test('keywords apply next to a 3.1 type list', () => {
  // `type: ['string', 'null']` is a nullable string once parsed; read from
  // the document as written, it named no single type, and `minLength` was lost.
  const parsed = new ParseContext({
    input: { type: 'oas', value: document31 },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  }).parse(new StackTrail(['TEST']))
  const schemas = parsed.type === 'oas' ? parsed.value.components?.schemas : undefined
  const site = schemas?.['Site' as RefName]
  const maybe = atSite(site?.type === 'object' ? site.properties?.maybe : undefined)

  assertEquals(maybe.type === 'string' ? [maybe.minLength, maybe.nullable] : [], [new Present(3), true])
})

/** A reference to a string with a description and extensions, with `siblings` next to it. */
const toNameRef = (siblings: Partial<RefFields<'schema'>> = {}) =>
  toSchemaRefs(() => ({
    Name: new OasString({ ...fillers.OasString, description: new Present('A name.'), extensionFields: { 'x-a': 1 } })
  })).ref('Name', siblings)

Deno.test('a ref with nothing next to it gives each keyword as a schema without it does', () => {
  const bare = toNameRef()

  assertEquals(
    [bare.title, bare.description, bare.default, bare.enums, bare.format, bare.example, bare.examples, bare.minLength],
    Array.from({ length: 8 }, () => nothing)
  )
  assertEquals([bare.properties, bare.required, bare.extensionFields], [{}, [], {}])
  assertEquals([bare.nullable, bare.readOnly, bare.additionalProperties], [false, false, undefined])
  assertEquals(bare.siblings, {})
  assertEquals(bare.hasSiblings(), false)
})

Deno.test('a ref gives a description with no text as nothing, and it still removes the description of the target', () => {
  const blank = toNameRef({ description: new Present('') })

  assertEquals(blank.description, nothing)
  assertEquals(blank.siblings, { description: new Present('') })
  assertEquals(blank.resolve().description, nothing)
  assertEquals(toNameRef().resolve().description, new Present('A name.'))
})

Deno.test('a default of null next to a ref is a value', () => {
  assertEquals(toNameRef({ default: new Present(null) }).default, new Present(null))
})
