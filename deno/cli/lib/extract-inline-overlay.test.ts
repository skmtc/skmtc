import { assertEquals } from '@std/assert'
import { extractInlineSchemas } from '@skmtc/core/extractInlineSchemas'
import { applyOverlayTexts } from '@/lib/overlay-wasm.ts'

// The step gives a document and an Overlay. They must say the same thing:
// a consumer who applies the Overlay with `skmtc overlay` gets the document
// that generation gets. The Overlay is applied here by the same module as
// `skmtc overlay` uses.

const object = (properties: Record<string, unknown>) => ({ type: 'object', properties })

const document = {
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  paths: {
    "/users/{id}/it's": {
      post: {
        requestBody: {
          content: {
            'application/json': { schema: object({ address: object({ city: { type: 'string' } }) }) },
            'multipart/form-data': { schema: object({ file: { type: 'string' } }) }
          }
        },
        responses: {
          '200': {
            content: { 'application/json': { schema: { type: 'array', items: object({ id: { type: 'string' } }) } } }
          }
        }
      }
    }
  },
  components: {
    schemas: {
      // The trap: a schema in a list. An Overlay cannot put a value at an
      // index, so the actions empty the item and then give it the `$ref`.
      Pet: {
        oneOf: [object({ bark: { type: 'boolean' } }), { $ref: '#/components/schemas/Cat' }],
        description: 'A dog or a cat.'
      },
      Cat: object({ role: { type: 'string', enum: ['house', 'barn'] } })
    }
  }
}

Deno.test('the Overlay of the step gives the document of the step', () => {
  const result = extractInlineSchemas({ document: JSON.parse(JSON.stringify(document)) })

  if (result.overlay === undefined) {
    throw new Error('The step moved nothing')
  }

  const applied = applyOverlayTexts({
    document: JSON.stringify(document),
    overlays: [JSON.stringify(result.overlay)],
    indent: 0
  })

  if ('error' in applied) {
    throw new Error(applied.error)
  }

  const problems = applied.reports.flatMap(report => [
    report.error,
    ...report.actions.flatMap(action => [action.error, action.warning])
  ])

  // Six for their structure, and the array of the 200 response as a root schema.
  assertEquals(result.extracted.length, 7)
  assertEquals(
    problems.filter(problem => problem !== null),
    []
  )
  assertEquals(JSON.parse(applied.json), result.document)
})

// A document with no `components` gets one from the first action.
Deno.test('the Overlay adds components to a document that has none', () => {
  const bare = { openapi: '3.0.3', info: document.info, paths: document.paths }
  const result = extractInlineSchemas({ document: JSON.parse(JSON.stringify(bare)) })

  const applied = applyOverlayTexts({
    document: JSON.stringify(bare),
    overlays: [JSON.stringify(result.overlay)],
    indent: 0
  })

  if ('error' in applied) {
    throw new Error(applied.error)
  }

  assertEquals(JSON.parse(applied.json), result.document)
})
