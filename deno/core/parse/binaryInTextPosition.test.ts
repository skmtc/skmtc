/**
 * A string with `format: binary` is a file. Where the value can only be text
 * (a JSON, URL-encoded, XML or `text/*` body or response, and the schema of a
 * parameter or of a response header), the parser reads it as a plain string
 * and logs `BINARY_IN_TEXT_POSITION`. A body that can carry bytes keeps it
 * (`ParseContext.toStringFormat`, skmtc/skmtc#806).
 */

import { assert, assertEquals } from '@std/assert'
import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { toJsonSchema } from '@/test/toJsonSchema.ts'

const file = { type: 'string', format: 'binary' }
const text = { type: 'string' }
const toObject = (properties: Record<string, unknown>) => ({ type: 'object', properties })
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const toContent = (schemas: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(schemas).map(([mediaType, schema]) => [mediaType, { schema }]))

type ParseArgs = {
  openapi: string
  /** The schema of each media type of the request body of `POST /files`. */
  body?: Record<string, unknown>
  /** The schema of each media type of its `200` response. */
  response?: Record<string, unknown>
  parameters?: unknown[]
  headers?: Record<string, unknown>
  schemas?: Record<string, unknown>
  webhooks?: Record<string, unknown>
}

type LoggedIssue = { level: string; type: string; location: string; message: string }

/** The message of the issue for a string that the text position at `position` reaches. */
const toMessage = (position: string, result = 'It is read as a plain string.'): string =>
  `A string with format "binary" is a file, and the value at '${position}' can only be text. ${result}`

const STAYS = 'It stays a file, because a position that can carry bytes uses the schema too.'

const BODY = '#/paths/~1files/post/requestBody/content'
const RESPONSE = '#/paths/~1files/post/responses/200/content'

const parse = ({ openapi, body, response = {}, parameters = [], headers = {}, schemas = {}, webhooks }: ParseArgs) => {
  const operation = {
    parameters,
    ...(body === undefined ? {} : { requestBody: { content: toContent(body) } }),
    responses: { '200': { description: 'ok', headers, content: toContent(response) } }
  }
  const context = new ParseContext({
    input: {
      type: 'oas',
      // Documents in the wild hold what the parser's input type does not allow.
      value: JSON.parse(
        JSON.stringify({
          openapi,
          info: { title: 't', version: '1' },
          paths: { '/files': { post: operation } },
          ...(webhooks === undefined ? {} : { webhooks }),
          components: { schemas }
        })
      )
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })
  const parsed = context.parse(new StackTrail(['TEST']))

  assert(parsed.type === 'oas')

  const [parsedOperation] = parsed.value.operations

  assert(parsedOperation !== undefined)

  const written: unknown = JSON.parse(
    JSON.stringify({
      operation: toJsonSchema(parsedOperation),
      components: {
        schemas: Object.fromEntries(
          Object.entries(parsed.value.components?.schemas ?? {}).map(([name, schema]) => [name, toJsonSchema(schema)])
        )
      }
    })
  )

  /** The parsed value at `keys` below the operation, or below `components` when the first key is that. A `$ref` to a schema on the way is followed. */
  const read = (...keys: string[]): unknown => {
    const toTarget = (value: unknown): unknown =>
      isPlainObject(value) && typeof value.$ref === 'string'
        ? toTarget(read('components', 'schemas', value.$ref.replace('#/components/schemas/', '')))
        : value
    const start = keys[0] === 'components' ? written : isPlainObject(written) ? written.operation : undefined

    return toTarget(
      keys.reduce<unknown>((value, key) => {
        const target = toTarget(value)

        if (Array.isArray(target)) {
          return target[Number(key)]
        }

        return isPlainObject(target) ? target[key] : undefined
      }, start)
    )
  }

  const issues: LoggedIssue[] = context.issues
    .filter(({ type }) => type === 'BINARY_IN_TEXT_POSITION')
    .map(({ level, type, location, message }) => ({ level, type, location, message }))

  return { read, issues, context }
}

const toIssue = (location: string, message: string): LoggedIssue => ({
  level: 'warning',
  type: 'BINARY_IN_TEXT_POSITION',
  location,
  message
})

for (const openapi of ['3.0.3', '3.1.0', '3.2.0']) {
  for (const mediaType of ['application/json', 'application/vnd.api+json', 'application/x-www-form-urlencoded', 'application/xml']) {
    Deno.test(`${openapi} a binary property of a ${mediaType} request body is a plain string`, () => {
      const { read, issues } = parse({ openapi, body: { [mediaType]: toObject({ upload: file, name: text }) } })

      assertEquals(read('requestBody', 'content', mediaType, 'schema', 'properties', 'upload'), text)
      assertEquals(issues, [
        toIssue(
          `TEST:paths:/files:post:requestBody:content:${mediaType}:schema:properties:upload`,
          toMessage(`${BODY}/${mediaType.replace('/', '~1')}/schema`)
        )
      ])
    })
  }

  Deno.test(`${openapi} a binary property of a JSON response is a plain string`, () => {
    const { read, issues } = parse({ openapi, response: { 'application/json': toObject({ items: { type: 'array', items: file } }) } })

    assertEquals(read('responses', '200', 'content', 'application/json', 'schema', 'properties', 'items', 'items'), text)
    assertEquals(issues, [
      toIssue(
        'TEST:paths:/files:post:responses:200:content:application/json:schema:properties:items:items',
        toMessage(`${RESPONSE}/application~1json/schema`)
      )
    ])
  })

  for (const mediaType of ['application/json', 'text/csv']) {
    Deno.test(`${openapi} a whole ${mediaType} body that is binary is a plain string`, () => {
      const { read, issues } = parse({ openapi, body: { [mediaType]: file }, response: { [mediaType]: file } })

      assertEquals(read('requestBody', 'content', mediaType, 'schema'), text)
      assertEquals(read('responses', '200', 'content', mediaType, 'schema'), text)
      assertEquals(issues, [
        toIssue(
          `TEST:paths:/files:post:requestBody:content:${mediaType}:schema`,
          toMessage(`${BODY}/${mediaType.replace('/', '~1')}/schema`)
        ),
        toIssue(
          `TEST:paths:/files:post:responses:200:content:${mediaType}:schema`,
          toMessage(`${RESPONSE}/${mediaType.replace('/', '~1')}/schema`)
        )
      ])
    })
  }

  for (const mediaType of ['multipart/form-data', 'application/octet-stream', 'image/png', '*/*', 'application/pdf']) {
    Deno.test(`${openapi} a ${mediaType} body keeps a binary string`, () => {
      const { read, issues } = parse({
        openapi,
        body: { [mediaType]: file },
        response: { [mediaType]: toObject({ upload: file, nested: toObject({ pages: { type: 'array', items: file } }) }) }
      })

      assertEquals(read('requestBody', 'content', mediaType, 'schema'), file)
      assertEquals(read('responses', '200', 'content', mediaType, 'schema', 'properties', 'upload'), file)
      assertEquals(
        read('responses', '200', 'content', mediaType, 'schema', 'properties', 'nested', 'properties', 'pages', 'items'),
        file
      )
      assertEquals(issues, [])
    })
  }

  Deno.test(`${openapi} the schema of a parameter or of a response header that is binary is a plain string`, () => {
    const { read, issues } = parse({
      openapi,
      parameters: [
        { name: 'upload', in: 'query', schema: file },
        { name: 'X-Upload', in: 'header', schema: { type: 'array', items: file } }
      ],
      headers: { 'X-File': { schema: file } }
    })

    assertEquals(read('parameters', '0', 'schema'), text)
    assertEquals(read('parameters', '1', 'schema', 'items'), text)
    assertEquals(read('responses', '200', 'headers', 'X-File', 'schema'), text)
    assertEquals(issues, [
      toIssue('TEST:paths:/files:post:parameters:0:schema', toMessage('#/paths/~1files/post/parameters/0/schema')),
      toIssue('TEST:paths:/files:post:parameters:1:schema:items', toMessage('#/paths/~1files/post/parameters/1/schema')),
      toIssue(
        'TEST:paths:/files:post:responses:200:headers:X-File:schema',
        toMessage('#/paths/~1files/post/responses/200/headers/X-File/schema')
      )
    ])
  })

  Deno.test(`${openapi} the content of a parameter is as that of a body`, () => {
    const { read, issues } = parse({
      openapi,
      parameters: [
        { name: 'filter', in: 'query', content: toContent({ 'application/json': toObject({ upload: file }) }) },
        { name: 'raw', in: 'query', content: toContent({ 'application/octet-stream': file }) }
      ]
    })

    assertEquals(read('parameters', '0', 'content', 'application/json', 'schema', 'properties', 'upload'), text)
    assertEquals(read('parameters', '1', 'content', 'application/octet-stream', 'schema'), file)
    assertEquals(issues, [
      toIssue(
        'TEST:paths:/files:post:parameters:0:content:application/json:schema:properties:upload',
        toMessage('#/paths/~1files/post/parameters/0/content/application~1json/schema')
      )
    ])
  })

  Deno.test(`${openapi} each media type of one body decides for its own copy of an inline schema`, () => {
    const schema = toObject({ upload: file })
    const { read, issues } = parse({ openapi, body: { 'multipart/form-data': schema, 'application/json': schema } })

    assertEquals(read('requestBody', 'content', 'multipart/form-data', 'schema', 'properties', 'upload'), file)
    assertEquals(read('requestBody', 'content', 'application/json', 'schema', 'properties', 'upload'), text)
    assertEquals(issues, [
      toIssue(
        'TEST:paths:/files:post:requestBody:content:application/json:schema:properties:upload',
        toMessage(`${BODY}/application~1json/schema`)
      )
    ])
  })

  Deno.test(`${openapi} a component that only a JSON body reaches has its binary strings as plain strings`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'application/json': ref('Upload') },
      schemas: { Upload: toObject({ data: file }) }
    })

    assertEquals(read('components', 'schemas', 'Upload', 'properties', 'data'), text)
    assertEquals(issues, [
      toIssue('TEST:components:schemas:Upload:properties:data', toMessage(`${BODY}/application~1json/schema`))
    ])
  })

  Deno.test(`${openapi} a component that only a multipart body reaches keeps its binary strings`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'multipart/form-data': ref('Upload') },
      schemas: { Upload: toObject({ data: file }) }
    })

    assertEquals(read('components', 'schemas', 'Upload', 'properties', 'data'), file)
    assertEquals(issues, [])
  })

  Deno.test(`${openapi} a component that a multipart body and a JSON response reach keeps the file, with an issue`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'multipart/form-data': ref('Upload') },
      response: { 'application/json': ref('Upload') },
      schemas: { Upload: toObject({ data: file }) }
    })

    assertEquals(read('components', 'schemas', 'Upload', 'properties', 'data'), file)
    assertEquals(issues, [
      toIssue('TEST:components:schemas:Upload:properties:data', toMessage(`${RESPONSE}/application~1json/schema`, STAYS))
    ])
  })

  Deno.test(`${openapi} a component is reached through a second component`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'application/json': toObject({ document: ref('Document') }) },
      response: { 'multipart/mixed': toObject({ pages: { type: 'array', items: ref('Page') } }) },
      schemas: {
        Document: toObject({ attachment: ref('Attachment') }),
        Attachment: toObject({ data: file }),
        Page: toObject({ image: ref('Image') }),
        Image: file
      }
    })

    assertEquals(read('components', 'schemas', 'Attachment', 'properties', 'data'), text)
    assertEquals(read('components', 'schemas', 'Image'), file)
    assertEquals(issues, [
      toIssue('TEST:components:schemas:Attachment:properties:data', toMessage(`${BODY}/application~1json/schema`))
    ])
  })

  Deno.test(`${openapi} a cycle of components is reached once`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'application/json': ref('Folder') },
      schemas: {
        Folder: toObject({ icon: file, entries: { type: 'array', items: ref('Entry') } }),
        Entry: toObject({ data: file, parent: ref('Folder') })
      }
    })

    assertEquals(read('components', 'schemas', 'Folder', 'properties', 'icon'), text)
    assertEquals(read('components', 'schemas', 'Entry', 'properties', 'data'), text)
    assertEquals(issues, [
      toIssue('TEST:components:schemas:Folder:properties:icon', toMessage(`${BODY}/application~1json/schema`)),
      toIssue('TEST:components:schemas:Entry:properties:data', toMessage(`${BODY}/application~1json/schema`))
    ])
  })

  Deno.test(`${openapi} a component that no operation reaches is left as written`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'application/json': toObject({ name: text }) },
      schemas: { Unused: toObject({ data: file, other: ref('AlsoUnused') }), AlsoUnused: file }
    })

    assertEquals(read('components', 'schemas', 'Unused', 'properties', 'data'), file)
    assertEquals(read('components', 'schemas', 'AlsoUnused'), file)
    assertEquals(issues, [])
  })

  Deno.test(`${openapi} a schema that a $ref points at below a component is in each position that reaches it`, () => {
    const { read, issues } = parse({
      openapi,
      body: { 'multipart/form-data': toObject({ upload: { $ref: '#/components/schemas/Upload/properties/data' } }) },
      response: { 'application/json': ref('Upload') },
      schemas: { Upload: toObject({ data: file }) }
    })

    assertEquals(read('components', 'schemas', 'Upload', 'properties', 'data'), file)
    assertEquals(issues, [
      toIssue('TEST:components:schemas:Upload:properties:data', toMessage(`${RESPONSE}/application~1json/schema`, STAYS))
    ])
  })
}

Deno.test('3.2.0 a media type that is a $ref has the position of the entry that refers to it', () => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: JSON.parse(
        JSON.stringify({
          openapi: '3.2.0',
          info: { title: 't', version: '1' },
          paths: {
            '/files': {
              post: {
                requestBody: {
                  content: {
                    'application/json': { $ref: '#/components/mediaTypes/Upload' },
                    'multipart/form-data': { $ref: '#/components/mediaTypes/Upload' }
                  }
                },
                responses: { '204': { description: 'ok' } }
              }
            }
          },
          components: { mediaTypes: { Upload: { schema: toObject({ data: ref('Data') }) } }, schemas: { Data: file } }
        })
      )
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  context.parse(new StackTrail(['TEST']))

  assertEquals(context.schemaPositions.at('#/components/schemas/Data'), {
    request: true,
    response: false,
    bytes: true,
    text: `${BODY}/application~1json/schema`
  })
  assertEquals(
    context.issues.filter(({ type }) => type === 'BINARY_IN_TEXT_POSITION').map(({ location, message }) => ({ location, message })),
    [{ location: 'TEST:components:schemas:Data', message: toMessage(`${BODY}/application~1json/schema`, STAYS) }]
  )
})

for (const openapi of ['3.1.0', '3.2.0']) {
  Deno.test(`${openapi} a component that only a webhook uses is left as written`, () => {
    const { read, issues } = parse({
      openapi,
      webhooks: {
        uploaded: {
          post: {
            requestBody: { content: toContent({ 'application/json': ref('Event') }) },
            responses: { '200': { description: 'ok' } }
          }
        }
      },
      schemas: { Event: toObject({ data: file }) }
    })

    assertEquals(read('components', 'schemas', 'Event', 'properties', 'data'), file)
    assertEquals(issues, [])
  })

  Deno.test(`${openapi} contentMediaType: application/octet-stream is the same file as format: binary`, () => {
    const octets = { type: 'string', contentMediaType: 'application/octet-stream' }
    const { read, issues } = parse({
      openapi,
      body: { 'application/json': toObject({ upload: octets }), 'multipart/form-data': toObject({ upload: octets }) }
    })

    assertEquals(read('requestBody', 'content', 'application/json', 'schema', 'properties', 'upload'), text)
    assertEquals(read('requestBody', 'content', 'multipart/form-data', 'schema', 'properties', 'upload'), file)
    assertEquals(issues.length, 1)
  })
}
