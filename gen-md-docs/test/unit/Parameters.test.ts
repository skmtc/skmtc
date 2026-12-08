import { assert, assertEquals } from '@std/assert'
import { OasInteger } from '@skmtc/core/OasInteger'
import { OasObject } from '@skmtc/core/OasObject'
import { OasParameter } from '@skmtc/core/OasParameter'
import { OasString } from '@skmtc/core/OasString'
import { Parameters } from '../../src/snippets/Parameters.ts'
import { toGenerateContext } from '../helpers/toGenerateContext.ts'
import { toParsedDocument } from '../helpers/toParsedDocument.ts'
import { Present } from '@skmtc/core/Nothing'

/** The document the snippets are written in, suffixed as the engine names a projection's file. */
const DOC = '@/docs/test.generated.md'

Deno.test('Parameters - renders a heading and a parameter with its description', () => {
  const snippet = new Parameters({
    context: toGenerateContext(),
    destinationPath: DOC,
    title: 'Path parameters',
    parameters: [
      new OasParameter({
        ...OasParameter.filler, name: 'id',
        location: 'path',
        required: true,
        description: new Present('The pet identifier'),
        schema: new OasString(OasString.filler)
      })
    ]
  })

  assertEquals(
    snippet.toString(),
    '## Path parameters\n\n**id** `string` required — The pet identifier'
  )
})

Deno.test('Parameters - separates multiple parameters with a blank line', () => {
  const snippet = new Parameters({
    context: toGenerateContext(),
    destinationPath: DOC,
    title: 'Query parameters',
    parameters: [
      new OasParameter({ ...OasParameter.filler, name: 'page', location: 'query', schema: new OasInteger(OasInteger.filler) }),
      new OasParameter({ ...OasParameter.filler, name: 'limit', location: 'query', schema: new OasInteger(OasInteger.filler) })
    ]
  })

  assertEquals(
    snippet.toString(),
    '## Query parameters\n\n**page** `integer`\n\n**limit** `integer`'
  )
})

Deno.test('Parameters - expands the fields of an object parameter', () => {
  const snippet = new Parameters({
    context: toGenerateContext(),
    destinationPath: DOC,
    title: 'Query parameters',
    parameters: [
      new OasParameter({
        ...OasParameter.filler, name: 'filter',
        location: 'query',
        description: new Present('Filter criteria'),
        schema: new OasObject({ ...OasObject.filler, properties: { status: new OasString(OasString.filler) } })
      })
    ]
  })

  assertEquals(
    snippet.toString(),
    '## Query parameters\n\n**filter** `object` — Filter criteria\n- **status** `string`'
  )
})

Deno.test('Parameters - a content parameter renders the JSON schema when a non-JSON media type comes first', () => {
  const parsed = toParsedDocument({
    openapi: '3.0.0',
    info: { title: 'Test', version: '1.0.0' },
    paths: {
      '/pets': {
        get: {
          parameters: [
            {
              name: 'filter',
              in: 'query',
              content: {
                'text/plain': { schema: { type: 'string' } },
                'application/vnd.api+json': {
                  schema: { type: 'object', properties: { status: { type: 'string' } } }
                }
              }
            }
          ],
          responses: { '204': { description: 'No pets' } }
        }
      }
    }
  })

  assert(parsed.type === 'oas')

  const snippet = new Parameters({
    context: toGenerateContext({ oasDocument: parsed }),
    destinationPath: DOC,
    title: 'Query parameters',
    parameters: parsed.value.operations[0].toParams(['query'])
  })

  assertEquals(
    snippet.toString(),
    '## Query parameters\n\n**filter** `object`\n- **status** `string`\n\nContent types: `text/plain`, `application/vnd.api+json`'
  )
})
