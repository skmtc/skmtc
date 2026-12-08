import { assert, assertEquals, assertExists, assertThrows } from '@std/assert'
import { OasArray } from '@skmtc/core/OasArray'
import { OasIntersection } from '@skmtc/core/OasIntersection'
import { OasNumber } from '@skmtc/core/OasNumber'
import { OasObject } from '@skmtc/core/OasObject'
import { OasString } from '@skmtc/core/OasString'
import { OasUnion } from '@skmtc/core/OasUnion'
import { Schema, toSiteTypeInfo } from '../../src/snippets/Schema.ts'
import { DocumentSchema } from '../../src/snippets/DocumentSchema.ts'
import { MdFile } from '../../src/lang/MdFile.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'
import { toParsedDocument } from '../helpers/toParsedDocument.ts'
import { docsSystem } from '../helpers/docsSystem.ts'
import { Present } from '@skmtc/core/Nothing'

/** The document the snippets are written in, suffixed as the engine names a projection's file. */
const DOC = '@/docs/test.generated.md'

Deno.test('Schema - renders a named scalar with its description', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'id',
    schema: new OasString({ ...OasString.filler, description: new Present('The pet identifier') }),
    required: true
  })

  assertEquals(snippet.toString(), '**id** `string` required — The pet identifier')
})

Deno.test('Schema - renders the format modifier from the schema', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'createdAt',
    schema: new OasString({ ...OasString.filler, format: new Present('date-time') }),
    required: true
  })

  assertEquals(snippet.toString(), '**createdAt** `string` date-time required')
})

Deno.test('Schema - renders enum values and omits required when optional', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'status',
    schema: new OasString({ ...OasString.filler, enums: new Present(['active', 'inactive']) }),
    required: false
  })

  assertEquals(snippet.toString(), '**status** `string` (`active`, `inactive`)')
})

Deno.test('Schema - drops the bold name for a root schema', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasString(OasString.filler),
    required: true
  })

  assertEquals(snippet.toString(), '`string` required')
})

Deno.test('Schema - renders object properties as a nested bullet list', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasObject({
      ...OasObject.filler, properties: { id: new OasString(OasString.filler), name: new OasString(OasString.filler) },
      required: ['id']
    }),
    required: false
  })

  assertEquals(snippet.toString(), '`object`\n- **id** `string` required\n- **name** `string`')
})

Deno.test('Schema - indents a nested object one level deeper', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasObject({
      ...OasObject.filler, properties: {
        owner: new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler) } })
      }
    }),
    required: false
  })

  assertEquals(snippet.toString(), '`object`\n- **owner** `object`\n  - **name** `string`')
})

Deno.test('Schema - renders an array of scalars as a leaf', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'tags',
    schema: new OasArray({ ...OasArray.filler, items: new OasString(OasString.filler) }),
    required: false
  })

  assertEquals(snippet.toString(), '**tags** `string[]`')
})

Deno.test('Schema - expands the item properties of an object array', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasObject({
      ...OasObject.filler, properties: {
        addresses: new OasArray({
          ...OasArray.filler, items: new OasObject({ ...OasObject.filler, properties: { city: new OasString(OasString.filler) } })
        })
      }
    }),
    required: false
  })

  assertEquals(snippet.toString(), '`object`\n- **addresses** `object[]`\n  - **city** `string`')
})

Deno.test('Schema - renders union members as bullets', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasUnion({ ...OasUnion.filler, members: [new OasString(OasString.filler), new OasNumber(OasNumber.filler)] }),
    required: false
  })

  assertEquals(snippet.toString(), '`union`\n- `string`\n- `number`')
})

Deno.test('Schema - renders intersection members as bullets', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: undefined,
    schema: new OasIntersection({
      ...OasIntersection.filler, members: [
        new OasObject({ ...OasObject.filler, properties: { kind: new OasString(OasString.filler) }, required: ['kind'] }),
        new OasObject({ ...OasObject.filler, properties: { name: new OasString(OasString.filler) } })
      ],
      nullable: true
    }),
    required: false
  })

  assertEquals(
    snippet.toString(),
    '`intersection` nullable\n- `object`\n  - **kind** `string` required\n- `object`\n  - **name** `string`'
  )
})

Deno.test('Schema - renders string length, pattern and default constraints', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'username',
    schema: new OasString({ ...OasString.filler, minLength: new Present(3), maxLength: new Present(20), pattern: new Present('^[a-z]+$'), default: new Present('guest') }),
    required: true
  })

  assertEquals(
    snippet.toString(),
    '**username** `string` required (min length: 3, max length: 20, pattern: `^[a-z]+$`, default: `guest`)'
  )
})

Deno.test('Schema - renders numeric range with read-only and deprecated flags', () => {
  const snippet = new Schema({
    context: toGenerateContext(),
    name: 'age',
    schema: new OasNumber({ ...OasNumber.filler, minimum: new Present(0), maximum: new Present(120), readOnly: true, deprecated: true }),
    required: false
  })

  assertEquals(snippet.toString(), '**age** `number` deprecated read-only (minimum: 0, maximum: 120)')
})

Deno.test('Schema - a $ref that names nothing renders its name, marked unresolved, with no definition', () => {
  // The docs list every ref kind in `danglingRefs`, so the parser keeps the operation.
  const parsed = toParsedDocument({
    openapi: '3.0.0',
    info: { title: 'Test', version: '1.0.0' },
    paths: {
      '/x': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Missing' } } }
          },
          responses: { '200': { description: 'ok' } }
        }
      }
    }
  }, { system: docsSystem })

  assert(parsed.type === 'oas')

  const bodyRef = parsed.value.operations[0].toRequestBody(({ schema }) => schema)
  assertExists(bodyRef)

  const context = toGenerateContext({ oasDocument: parsed })

  // No crash: the dangling ref renders its name, marked, with no anchor link.
  const body = new Schema({ context, name: undefined, schema: bodyRef, required: false })
  assertEquals(body.toString(), '`Missing` (unresolved $ref)')
  assertEquals(body.links, [])

  // And written in a document, it inserts nothing, so no broken definition is written.
  new DocumentSchema({ context, schema: body, documentPath: DOC })
  assertEquals(context.getFile(DOC), undefined)
})

Deno.test('Schema - renders a $ref by name, linked to its definition in the same document, defined once and cycle-safe', () => {
  const parsed = toParsedDocument({
    openapi: '3.0.0',
    info: { title: 'Test', version: '1.0.0' },
    paths: {
      '/node': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } }
          },
          responses: { '200': { description: 'ok' } }
        }
      }
    },
    components: {
      schemas: {
        Node: {
          type: 'object',
          properties: { id: { type: 'string' }, next: { $ref: '#/components/schemas/Node' } },
          required: ['id']
        }
      }
    }
  })

  assert(parsed.type === 'oas')

  const bodyRef = parsed.value.operations[0].toRequestBody(({ schema }) => schema)
  assertExists(bodyRef)

  const context = toGenerateContext({ oasDocument: parsed })

  // In the body, the ref is a leaf — its name, linked to its definition.
  const body = new Schema({ context, name: undefined, schema: bodyRef, required: false })
  assertEquals(body.toString(), '[`Node`](#type-Node)')
  assertEquals(body.links.map(ref => ref.refName), ['Node'])

  // Written in a document, its type is defined once there; the recursive `next` links back (no loop).
  new DocumentSchema({ context, schema: body, documentPath: DOC })
  const file = context.getFile(DOC)
  assert(file instanceof MdFile)
  assertEquals([...file.index.sections.keys()], ['Node'])
  assertEquals(
    `${file.index.sections.get('Node')}`,
    '### <a id="type-Node"></a>Node\n\n`object`\n- **id** `string` required\n- **next** [`Node`](#type-Node)'
  )
})

Deno.test('Schema - a schema type it has no case for fails and names the type', () => {
  // As if core had added a type after this snippet was written.
  const schema = Object.assign(new OasString(OasString.filler), { type: 'tuple' })

  assertThrows(
    () => new Schema({ context: toGenerateContext(), name: 'id', schema, required: true }),
    Error,
    'Unhandled schema type: tuple'
  )
})

Deno.test('toSiteTypeInfo - a site it has no case for fails and names its type', () => {
  // As if `toSiteSchema` had added a kind of site after this was written.
  const site = Object.assign({ type: 'alias' as const }, { type: 'inline' })

  assertThrows(
    () => toSiteTypeInfo({ context: toGenerateContext(), schema: new OasString(OasString.filler), required: true, site }),
    Error,
    'Unhandled schema site type: inline'
  )
})
