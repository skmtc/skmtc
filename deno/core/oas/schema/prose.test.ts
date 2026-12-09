import { assert, assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing } from '@/dsl/Nothing.ts'
import type { RefName } from '@/types/RefName.ts'
import { Present } from '@/dsl/Nothing.ts'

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

  return (refName: string) => result.value.components.schemas[refName as RefName].resolve()
}

const target = { type: 'string', title: 'Target title', description: 'Target text' }

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a description next to a reference replaces the target's`, () => {
    const toSchema = parse(openapi, { Target: target, Site: { allOf: [{ $ref: '#/components/schemas/Target' }], description: 'Site text' } })

    assertEquals(toSchema('Site').description, new Present('Site text'))
  })

  Deno.test(`${openapi} description: '' next to a reference removes the target's, and gives nothing`, () => {
    // The reference keeps its keywords as written, and the merge reads the one it
    // gives through toProse. A keyword it leaves out keeps the target's text.
    const toSchema = parse(openapi, { Target: target, Site: { allOf: [{ $ref: '#/components/schemas/Target' }], description: '' } })

    assertEquals(toSchema('Site').description, nothing)
    assertEquals(toSchema('Site').title, new Present('Target title'))
  })

  Deno.test(`${openapi} a schema with no description, or only whitespace, gives nothing`, () => {
    const toSchema = parse(openapi, { Bare: { type: 'string' }, Blank: { type: 'string', description: ' \n ' } })

    assertEquals(toSchema('Bare').description, nothing)
    assertEquals(toSchema('Blank').description, nothing)
  })

  Deno.test(`${openapi} a description has no whitespace around it, and keeps the line breaks inside it`, () => {
    const toSchema = parse(openapi, {
      Padded: { type: 'object', title: ' Padded ', description: '\n  First line.\n\n  Second line.\n' }
    })

    assertEquals(toSchema('Padded').title, new Present('Padded'))
    assertEquals(toSchema('Padded').description, new Present('First line.\n\n  Second line.'))
  })

  Deno.test(`${openapi} a description next to a reference has no whitespace around it`, () => {
    const toSchema = parse(openapi, {
      Target: target,
      Site: { allOf: [{ $ref: '#/components/schemas/Target' }], description: 'Site text\n' }
    })

    assertEquals(toSchema('Site').description, new Present('Site text'))
  })
}
