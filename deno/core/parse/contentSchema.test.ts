import { assert, assertEquals, assertThrows } from '@std/assert'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { type Maybe, nothing, Present } from '@/dsl/Nothing.ts'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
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

/** The component that the `contentSchema` of a string refers to. `nothing` when it has none, or one that is no reference. */
const toContentName = ({ contentSchema }: OasString): Maybe<string> =>
  contentSchema.map(schema => (schema.isRef() ? schema.refName : nothing))

for (const version of ['3.1.0', '3.2.0']) {
  Deno.test(`${version}: a string keeps the media type and the schema of the value in it`, () => {
    const { event, data, issues } = read({ version, data: JSON_TEXT })

    assertEquals(issues, [])
    assert(data instanceof OasString)
    assertEquals(data.contentMediaType, new Present('application/json'))
    assertEquals(toContentName(data), new Present('Chunk'))

    assert(event instanceof OasObject)
    assertEquals<unknown>(event.traverse(['data', 'contentSchema']), data.contentSchema.valueOr(undefined))
    assert(event.traverse(['data', 'contentSchema', 'id']) instanceof OasString)
    assertThrows(() => event.traverse(['event', 'contentSchema']), Error, 'cannot traverse a "string" schema')
  })

  Deno.test(`${version}: the JSON of a string has the content keywords as plain values, and only when it has them`, () => {
    const { event, data } = read({ version, data: JSON_TEXT })

    assert(event instanceof OasObject)
    const written = JSON.parse(JSON.stringify([data, event.properties.event]))
    assertEquals(written, [
      { oasType: 'schema', type: 'string', contentMediaType: 'application/json', contentSchema: CHUNK, extensionFields: {} },
      { oasType: 'schema', type: 'string', extensionFields: {} }
    ])
  })

  Deno.test(`${version}: an inline object in a string becomes a component`, () => {
    const inline = { type: 'object', properties: { id: { type: 'string' } } }
    const { components, data, issues } = read({ version, data: { ...JSON_TEXT, contentSchema: inline } })

    assertEquals(issues, [])
    assert(data instanceof OasString)
    assertEquals(toContentName(data), new Present('Event_properties_data_contentSchema'))
    assert(components.Event_properties_data_contentSchema instanceof OasObject)
  })

  // Chat APIs end a stream with text that is not JSON.
  Deno.test(`${version}: a member of a union keeps the schema of its value`, () => {
    const { data } = read({ version, data: { anyOf: [{ type: 'string', const: '[DONE]' }, JSON_TEXT] } })

    const union = data?.type === 'custom' ? undefined : data?.resolve()
    assert(union instanceof OasUnion)
    const contents = union.members.map(member => {
      const schema = member.resolve()
      return schema instanceof OasString ? toContentName(schema) : nothing
    })
    assertEquals(contents, [nothing, new Present('Chunk')])
  })

  Deno.test(`${version}: a contentSchema with nothing that says what the text is, is reported and not kept`, () => {
    const { data, issues } = read({ version, data: { type: 'string', contentSchema: CHUNK } })

    assertEquals(issues, [
      { level: 'warning', type: 'UNEXPECTED_PROPERTY', message: "Unexpected property 'contentSchema' in 'schema:string'" }
    ])
    assert(data instanceof OasString)
    assertEquals(data.contentSchema, nothing)
  })

  Deno.test(`${version}: base64 and binary text keep their format`, () => {
    const base64 = read({ version, data: { ...JSON_TEXT, contentEncoding: 'base64' } })
    assertEquals(base64.issues, [])
    assert(base64.data instanceof OasString)
    assertEquals(base64.data.format, new Present('byte'))
    assertEquals(base64.data.contentMediaType, new Present('application/json'))
    assert(!toContentName(base64.data).isNothing())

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
    assertEquals(next.contentSchema.map(schema => schema.resolve()).valueOr(undefined), components.Node)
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
      assert(!toContentName(data).isNothing())
    }
  })

  Deno.test(`${version}: the content schemas of two members merge, as items do`, () => {
    const Other = { type: 'object', properties: { name: { type: 'string' } } }
    const other = { $ref: '#/components/schemas/Other' }

    for (const allOf of ['strict', 'latestWins'] as const) {
      const { data, issues } = read({
        version,
        // The second member leaves out the media type: it is lost if a merge takes the two keywords as one.
        data: { allOf: [JSON_TEXT, { type: 'string', contentSchema: other }] },
        schemas: { Other },
        system: { allOf }
      })

      assertEquals(issues, [])
      assert(data instanceof OasString)
      assertEquals(data.contentMediaType, new Present('application/json'))
      const value = data.contentSchema.map(schema => schema.resolve()).valueOr(undefined)
      assert(value instanceof OasObject)
      assertEquals(Object.keys(value.properties), ['id', 'name'])
    }
  })

  // Only the words differ, so nothing contradicts.
  Deno.test(`${version}: a description on one of two equal content schemas is not a conflict`, () => {
    const described = { ...JSON_TEXT, contentSchema: { ...CHUNK, description: 'One chunk.' } }
    const { data, issues } = read({ version, data: { allOf: [JSON_TEXT, described] } })

    assertEquals(issues, [])
    assert(data instanceof OasString)
    assertEquals(toContentName(data), new Present('Chunk'))
  })

  Deno.test(`${version}: members of an allOf with two kinds of text follow parse.allOf`, () => {
    const data = { allOf: [JSON_TEXT, { type: 'string', contentMediaType: 'text/plain' }] }

    const strict = read({ version, data })
    assertEquals(strict.issues.some(({ message }) => message.includes('conflicting contentMediaType')), true)

    // The schema describes the JSON of the earlier member, so it goes with the media type.
    const latest = read({ version, data, system: { allOf: 'latestWins' } })
    assert(latest.data instanceof OasString)
    assertEquals(latest.data.contentMediaType, new Present('text/plain'))
    assertEquals(latest.data.contentSchema, nothing)
  })

  Deno.test(`${version}: a member of a kept intersection with only the content keywords is a string`, () => {
    const { type: _type, ...content } = JSON_TEXT
    const { data, issues } = read({
      version,
      data: { allOf: [{ $ref: '#/components/schemas/Text' }, content] },
      schemas: { Text: { type: 'string' } },
      system: { intersections: 'all' }
    })

    assertEquals(issues, [])
    const intersection = data?.type === 'custom' ? undefined : data?.resolve()
    assert(intersection instanceof OasIntersection)
    const contents = intersection.members.map(member => member.resolve()).filter(member => member instanceof OasString && !toContentName(member).isNothing())
    assertEquals(contents.length, 1)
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
    assert(!toContentName(text).isNothing())
  })
}

Deno.test('3.0: the keywords are not part of the version, so both are reported', () => {
  const { data, issues } = read({ version: '3.0.3', data: JSON_TEXT })

  assertEquals(issues.map(({ message }) => message), [
    "Unexpected property 'contentMediaType' in 'schema:string'",
    "Unexpected property 'contentSchema' in 'schema:string'"
  ])
  assert(data instanceof OasString)
  assertEquals(data.contentSchema, nothing)
})
