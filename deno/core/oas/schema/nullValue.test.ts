import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing } from '@/dsl/Nothing.ts'
import type { RefName } from '@/types/RefName.ts'

const parse = (openapi: string, schemas: Record<string, unknown>) => {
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
  return (refName: string) => {
    const schema = result.value.components.schemas[refName as RefName].resolve()
    assert(schema.type === 'string', `${refName} is not a string`)

    return schema
  }
}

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

    assertEquals(toSchema('Site').default, null)
    assertEquals(toSchema('Site').example, null)
  })

  Deno.test(`${openapi} a site that sets no default keeps the target's`, () => {
    const toSchema = parse(openapi, { Target: target, Site: site({ description: 'Site text' }) })

    assertEquals(toSchema('Site').default, 'a')
  })
}

Deno.test('3.0.3 a schema with no default gives nothing, and default: null on a nullable schema gives null', () => {
  const toSchema = parse('3.0.3', {
    Bare: { type: 'string' },
    Null: { type: 'string', nullable: true, default: null }
  })

  assertEquals(toSchema('Bare').default, nothing)
  assertEquals(toSchema('Null').default, null)
})
