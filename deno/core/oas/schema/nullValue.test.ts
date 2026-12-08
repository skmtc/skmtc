import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing } from '@/dsl/Nothing.ts'
import type { RefName } from '@/types/RefName.ts'
import { Present } from '@/dsl/Nothing.ts'

const parseWithIssues = (openapi: string, schemas: Record<string, unknown>) => {
  const document: OpenAPIV3.Document = JSON.parse(
    JSON.stringify({ openapi, info: { title: 't', version: '0' }, paths: {}, components: { schemas } })
  )
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const result = context.parse(new StackTrail(['TEST']))
  assert(result.type === 'oas')

  // Each schema here resolves to a string; the type check narrows it.
  const toSchema = (refName: string) => {
    const schema = result.value.components.schemas[refName as RefName].resolve()
    assert(schema.type === 'string', `${refName} is not a string`)

    return schema
  }

  return { toSchema, issues: context.issues }
}

const parse = (openapi: string, schemas: Record<string, unknown>) => parseWithIssues(openapi, schemas).toSchema

const site = (keywords: Record<string, unknown>) => ({ allOf: [{ $ref: '#/components/schemas/Target' }], ...keywords })

// A nullable string, written the way each version writes one.
const nullableTargets: [string, Record<string, unknown>][] = [
  ['3.0.3', { type: 'string', nullable: true, default: 'a', example: 'b' }],
  ['3.1.0', { type: ['string', 'null'], default: 'a', example: 'b' }]
]

for (const [openapi, target] of nullableTargets) {
  Deno.test(`${openapi} default: null next to a reference to a nullable schema replaces the target's default`, () => {
    // `null` is a value. `??` would read it as missing and keep the target's 'a'.
    const toSchema = parse(openapi, { Target: target, Site: site({ default: null, example: null }) })

    assertEquals(toSchema('Site').default, new Present(null))
    assertEquals(toSchema('Site').example, new Present(null))
  })

  Deno.test(`${openapi} a site that sets no default keeps the target's`, () => {
    const toSchema = parse(openapi, { Target: target, Site: site({ description: 'Site text' }) })

    assertEquals(toSchema('Site').default, new Present('a'))
  })
}

Deno.test('3.0.3 a schema with no default gives nothing, and default: null on a nullable schema gives null', () => {
  const toSchema = parse('3.0.3', {
    Bare: { type: 'string' },
    Null: { type: 'string', nullable: true, default: null }
  })

  assertEquals(toSchema('Bare').default, nothing)
  assertEquals(toSchema('Null').default, new Present(null))
})

// `nullable` says whether a schema can be null. The two ways each version
// writes a nullable string, and a string that is not nullable.
const nullableString: [string, Record<string, unknown>, Record<string, unknown>][] = [
  ['3.0.3', { type: 'string', nullable: true }, { type: 'string' }],
  ['3.1.0', { type: ['string', 'null'] }, { type: 'string' }]
]

for (const [openapi, nullable, notNullable] of nullableString) {
  Deno.test(`${openapi} a nullable schema is nullable whether or not its enum lists null`, () => {
    const toSchema = parse(openapi, {
      Listed: { ...nullable, enum: ['a', null] },
      Unlisted: { ...nullable, enum: ['a'] }
    })

    assertEquals([toSchema('Listed').nullable, toSchema('Listed').enums], [true, new Present(['a', null])])
    assertEquals([toSchema('Unlisted').nullable, toSchema('Unlisted').enums], [true, new Present(['a'])])
  })

  Deno.test(`${openapi} a null member does not make a schema nullable: it is removed with a warning`, () => {
    const { toSchema, issues } = parseWithIssues(openapi, { Letter: { ...notNullable, enum: ['a', null] } })

    // Only the null member goes. Dropping the whole enum would let any string through.
    assertEquals([toSchema('Letter').nullable, toSchema('Letter').enums], [undefined, new Present(['a'])])
    assertEquals(
      issues.filter(({ type }) => type === 'INVALID_ENUM').map(({ level, message }) => ({ level, message })),
      [{ level: 'warning', message: 'Removed null from enum: the schema is not nullable' }]
    )
  })

  Deno.test(`${openapi} a null member next to a reference to a schema that is not nullable is removed`, () => {
    const toSchema = parse(openapi, { Target: { ...notNullable, enum: ['z'] }, Site: site({ enum: ['a', null] }) })

    assertEquals(toSchema('Site').enums, new Present(['a']))
  })

  // An enum with no member allows no value, and a generator has no form for it.
  Deno.test(`${openapi} an enum whose only member is null is removed from a schema that is not nullable`, () => {
    const { toSchema, issues } = parseWithIssues(openapi, {
      Letter: { ...notNullable, enum: [null] },
      Target: { ...notNullable, enum: ['z'] },
      Site: site({ enum: [null] })
    })

    assertEquals(toSchema('Letter').enums, nothing)
    // The site gives no enum of its own, so the target's enum stays.
    assertEquals(toSchema('Site').enums, new Present(['z']))
    assertEquals(
      issues.filter(({ type }) => type === 'INVALID_ENUM').map(({ level, message }) => ({ level, message })),
      [{ level: 'warning', message: 'Removed enum: null is its only member, and the schema is not nullable' }]
    )
  })
}
