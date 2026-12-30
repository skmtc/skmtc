import { assert, assertEquals, assertThrows } from '@std/assert'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { OasObject } from '@/oas/object/Object.ts'
import { OasString } from '@/oas/string/String.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import type { SystemSettings } from '@/types/Settings.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'

type ReadArgs = {
  version: string
  /** The schema of `data` in the event. */
  data: unknown
  /** More component schemas. */
  schemas?: Record<string, unknown>
  system?: SystemSettings
}

const CHUNK = { $ref: '#/components/schemas/Chunk' }
const JSON_TEXT = { type: 'string', contentMediaType: 'application/json', contentSchema: CHUNK }

/** Reads a document with one component, `Event`, as the `data` of a server-sent event has it. */
const read = ({ version, data, schemas = {}, system }: ReadArgs) => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: toDocumentObject(
        {
          openapi: version,
          info: { title: 't', version: '0' },
          paths: {},
          components: {
            schemas: {
              Chunk: { type: 'object', properties: { id: { type: 'string' } } },
              Event: { type: 'object', required: ['data'], properties: { event: { type: 'string' }, data } },
              ...schemas
            }
          }
        },
        'content schema document'
      )
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true,
    system
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  // By plain names, for the reader of a test.
  const components = Object.fromEntries(
    Object.entries(parsed.type === 'oas' ? (parsed.value.components?.schemas ?? {}) : {})
  )
  const event = components.Event

  return {
    components,
    event,
    data: event instanceof OasObject ? event.properties.data : undefined,
    issues: context.issues.map(({ level, type, message }) => ({ level, type, message }))
  }
}

for (const version of ['3.1.0', '3.2.0']) {
  Deno.test(`${version}: a string keeps the media type and the schema of the value in it`, () => {
    const { event, data, issues } = read({ version, data: JSON_TEXT })

    assertEquals(issues, [])
    assert(data instanceof OasString)
    assertEquals(data.contentMediaType, new Present('application/json'))
    assert(data.contentSchema?.isRef())
    assertEquals(data.contentSchema.refName, 'Chunk')

    assert(event instanceof OasObject)
    assertEquals(event.traverse(['data', 'contentSchema']), data.contentSchema)
    assert(event.traverse(['data', 'contentSchema', 'id']) instanceof OasString)
    assertThrows(() => event.traverse(['event', 'contentSchema']), Error, 'cannot traverse a "string" schema')
  })

  Deno.test(`${version}: an inline object in a string becomes a component`, () => {
    const inline = { type: 'object', properties: { id: { type: 'string' } } }
    const { components, data, issues } = read({ version, data: { ...JSON_TEXT, contentSchema: inline } })

    assertEquals(issues, [])
    assert(data instanceof OasString)
    assert(data.contentSchema?.isRef())
    assertEquals(data.contentSchema.refName, 'Event_properties_data_contentSchema')
    assert(components.Event_properties_data_contentSchema instanceof OasObject)
  })

  // Chat APIs end a stream with text that is not JSON.
  Deno.test(`${version}: a member of a union keeps the schema of its value`, () => {
    const { data } = read({ version, data: { anyOf: [{ type: 'string', const: '[DONE]' }, JSON_TEXT] } })

    const union = data?.type === 'custom' ? undefined : data?.resolve()
    assert(union instanceof OasUnion)
    const contents = union.members.map(member => {
      const schema = member.resolve()
      return schema instanceof OasString && schema.contentSchema?.isRef() ? schema.contentSchema.refName : undefined
    })
    assertEquals(contents, [undefined, 'Chunk'])
  })

  Deno.test(`${version}: a contentSchema with nothing that says what the text is, is reported and not kept`, () => {
    const { data, issues } = read({ version, data: { type: 'string', contentSchema: CHUNK } })

    assertEquals(issues, [
      { level: 'warning', type: 'UNEXPECTED_PROPERTY', message: "Unexpected property 'contentSchema' in 'schema:string'" }
    ])
    assert(data instanceof OasString)
    assertEquals(data.contentSchema, undefined)
  })

  Deno.test(`${version}: base64 and binary text keep their format`, () => {
    const base64 = read({ version, data: { ...JSON_TEXT, contentEncoding: 'base64' } })
    assertEquals(base64.issues, [])
    assert(base64.data instanceof OasString)
    assertEquals(base64.data.format, new Present('byte'))
    assertEquals(base64.data.contentMediaType, new Present('application/json'))
    assert(base64.data.contentSchema?.isRef())

    const binary = read({ version, data: { type: 'string', contentMediaType: 'application/octet-stream' } })
    assertEquals(binary.issues, [])
    assert(binary.data instanceof OasString)
    assertEquals(binary.data.format, new Present('binary'))
    assertEquals(binary.data.contentMediaType, nothing)
  })

  Deno.test(`${version}: a value that holds its own schema again parses and ends`, () => {
    const Node = { type: 'object', properties: { next: { ...JSON_TEXT, contentSchema: { $ref: '#/components/schemas/Node' } } } }
    const { components, issues } = read({ version, data: { $ref: '#/components/schemas/Node' }, schemas: { Node } })

    assertEquals(issues, [])
    const next = components.Node instanceof OasObject ? components.Node.properties.next : undefined
    assert(next instanceof OasString)
    assertEquals(next.contentSchema?.resolve(), components.Node)
  })

  Deno.test(`${version}: a reference to nothing is reported as it is in items`, () => {
    const nowhere = { $ref: '#/components/schemas/Nowhere' }
    const content = read({ version, data: { ...JSON_TEXT, contentSchema: nowhere } })
    const items = read({ version, data: { type: 'array', items: nowhere } })

    assert(content.issues.length > 0)
    assertEquals(content.issues, items.issues)
    assertEquals(Object.keys(content.components), Object.keys(items.components))
  })

  Deno.test(`${version}: allOf keeps the content of one member, and two that agree`, () => {
    const { type: _type, ...content } = JSON_TEXT
    const one = read({ version, data: { allOf: [{ type: 'string', maxLength: 9 }, content] } })
    const both = read({ version, data: { allOf: [JSON_TEXT, { ...JSON_TEXT, maxLength: 9 }] } })

    for (const { data, issues } of [one, both]) {
      assertEquals(issues, [])
      assert(data instanceof OasString)
      assertEquals(data.maxLength, new Present(9))
      assert(data.contentSchema?.isRef())
    }
  })

  Deno.test(`${version}: members of an allOf that disagree about the content follow parse.allOf`, () => {
    const other = { ...JSON_TEXT, contentSchema: { $ref: '#/components/schemas/Other' } }
    const schemas = { Other: { type: 'object', properties: { name: { type: 'string' } } } }
    const data = { allOf: [JSON_TEXT, other] }

    const strict = read({ version, data, schemas })
    assertEquals(strict.issues.some(({ message }) => message.includes('conflicting contentSchema')), true)

    const latest = read({ version, data, schemas, system: { allOf: 'latestWins' } })
    assert(latest.data instanceof OasString)
    assert(latest.data.contentSchema?.isRef())
    assertEquals(latest.data.contentSchema.refName, 'Other')
  })

  // `clone` copies field by field, so a field that it leaves out is lost at each `$ref` with a keyword next to it.
  Deno.test(`${version}: a reference with a description keeps the content of its target`, () => {
    const { data } = read({
      version,
      data: { $ref: '#/components/schemas/Text', description: 'One chunk.' },
      schemas: { Text: JSON_TEXT }
    })

    assert(data !== undefined && data.type !== 'custom' && data.isRef())
    const text = data.resolve()
    assert(text instanceof OasString)
    assertEquals(text.description, new Present('One chunk.'))
    assertEquals(text.contentMediaType, new Present('application/json'))
    assert(text.contentSchema?.isRef())
  })
}

Deno.test('3.0: the keywords are not part of the version, so both are reported', () => {
  const { data, issues } = read({ version: '3.0.3', data: JSON_TEXT })

  assertEquals(issues.map(({ message }) => message), [
    "Unexpected property 'contentMediaType' in 'schema:string'",
    "Unexpected property 'contentSchema' in 'schema:string'"
  ])
  assert(data instanceof OasString)
  assertEquals(data.contentSchema, undefined)
})
