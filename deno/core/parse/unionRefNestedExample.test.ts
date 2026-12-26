/**
 * A `$ref` member of a union stays a `$ref` when the merge with the keywords
 * beside the union changes only an example in it, at any depth (#752). The
 * merge removes the example of a schema that both sides limit, so the
 * comparison of the merged member with its target leaves out the examples.
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import type { OpenAPIV3 } from 'openapi-types'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { RefName } from '@/types/RefName.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

const parseSchemas = (openapi: string, schemas: Record<string, unknown>) => {
  const document = {
    openapi,
    info: { title: 'nested examples', version: '1' },
    paths: {},
    components: { schemas }
  } as unknown as OpenAPIV3.Document
  const context = new ParseContext({
    input: { type: 'oas', value: document },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  return parsed.type === 'oas' ? (parsed.value.components?.schemas ?? {}) : {}
}

/** The component that each member of the union `name` refers to. */
const toMemberRefs = (openapi: string, schemas: Record<string, unknown>, name: string) => {
  const union = parseSchemas(openapi, schemas)[name as RefName]

  assert(union !== undefined && union.type === 'union', `${name} is not a union`)

  return union.members.map(member => (member.isRef() ? member.$ref.split('/').at(-1) : 'inline'))
}

/** An object with one required property. */
const toObject = (name: string, property: unknown) => ({
  type: 'object',
  required: [name],
  properties: { [name]: property }
})

/** A union of `A` and `B` beside `property`, where `A` and `B` give `property` an example at some depth. */
const toSchemas = (toProperty: (example?: string) => unknown) => ({
  A: toObject('p', toProperty('a')),
  B: toObject('p', toProperty('b')),
  U: { ...toObject('p', toProperty()), oneOf: [ref('A'), ref('B')] }
})

const withExample = (schema: Record<string, unknown>, example?: string) =>
  example === undefined ? schema : { ...schema, example }

const toText = (example?: string) => withExample({ type: 'string', enum: ['a', 'b'] }, example)

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  Deno.test(`${openapi}: a discriminated union keeps its members as references when they give the discriminator an example`, () => {
    const schemas = {
      TemplateTextHeader: {
        type: 'object',
        required: ['text', 'type'],
        properties: { type: { type: 'string', enum: ['text'], example: 'image' }, text: { type: 'string' } }
      },
      TemplateMediaHeader: {
        type: 'object',
        required: ['type', 'url'],
        properties: { type: { type: 'string', enum: ['image', 'document', 'video'], example: 'image' }, url: { type: 'string' } }
      },
      TemplateHeader: {
        type: 'object',
        required: ['type'],
        properties: { type: { type: 'string', enum: ['text', 'image', 'document', 'video'], example: 'image' } },
        oneOf: [ref('TemplateTextHeader'), ref('TemplateMediaHeader')]
      }
    }

    assertEquals(toMemberRefs(openapi, schemas, 'TemplateHeader'), ['TemplateTextHeader', 'TemplateMediaHeader'])
  })

  Deno.test(`${openapi}: an example on a property keeps the member a reference`, () => {
    assertEquals(toMemberRefs(openapi, toSchemas(toText), 'U'), ['A', 'B'])
  })

  Deno.test(`${openapi}: an example on a property of a property keeps the member a reference`, () => {
    const toProperty = (example?: string) => toObject('q', toText(example))

    assertEquals(toMemberRefs(openapi, toSchemas(toProperty), 'U'), ['A', 'B'])
  })

  Deno.test(`${openapi}: an example on array items keeps the member a reference`, () => {
    const toProperty = (example?: string) => ({ type: 'array', items: toText(example) })

    assertEquals(toMemberRefs(openapi, toSchemas(toProperty), 'U'), ['A', 'B'])
  })

  Deno.test(`${openapi}: an example on additionalProperties keeps the member a reference`, () => {
    const toProperty = (example?: string) => ({ type: 'object', additionalProperties: toText(example) })

    assertEquals(toMemberRefs(openapi, toSchemas(toProperty), 'U'), ['A', 'B'])
  })

  // The trap: leaving out the examples must not hide a difference that is not an example.
  Deno.test(`${openapi}: a member that the merge changes in more than an example becomes a copy`, () => {
    const toProperty = (example?: string) =>
      example === undefined ? toObject('q', { type: 'string', maxLength: 10 }) : toObject('q', toText(example))

    assertEquals(toMemberRefs(openapi, toSchemas(toProperty), 'U').includes('A'), false)
  })
}
