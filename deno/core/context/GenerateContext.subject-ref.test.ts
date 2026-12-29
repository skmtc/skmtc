/**
 * The ref that the engine gives to a model generator says whether the
 * model comes from: `ref.origin`.
 */
import type { RefOrigin } from '@/helpers/refFns.ts'
import { assertEquals } from '@std/assert'
import { StackTrail } from '@/context/StackTrail.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { extractInlineSchemas } from '@/extract/extractInlineSchemas.ts'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { toDocumentObject } from '@/test/toDocumentObject.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { OpenAPIV3 } from 'openapi-types'

const MODELS = 'models'

const document = toDocumentObject(
  {
    openapi: '3.0.3',
    info: { title: 'Subject ref', version: '1.0.0' },
    paths: {
      '/cakes': {
        get: {
          responses: {
            '200': {
              description: 'The cakes.',
              content: {
                'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Cake' } } }
              }
            }
          }
        }
      }
    },
    components: { schemas: { Cake: { type: 'object' } } }
  },
  'subject ref document'
)

/** What `isSupported` of a model generator got for each model: its name, and where it comes from. */
const toSubjectRefs = (input: OpenAPIV3.Document): [string, RefOrigin][] => {
  const seen: [string, RefOrigin][] = []

  const stack = {
    [MODELS]: toModelEntry({
      id: MODELS,
      toEnrichmentSchema: () => emptyEnrichmentSchema,
      isSupported: ({ ref }) => {
        seen.push([ref.refName, ref.origin])

        return true
      },
      transform: () => {}
    })
  }

  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
  const generators = <E = undefined>(): GeneratorsMapContainer<E> => stack

  toArtifacts({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: input },
    settings: { basePath: './src' },
    toGeneratorConfigMap: generators,
    startAt: 0,
    silent: true,
    stackTrail: new StackTrail(['TEST'])
  })

  return [...new Map(seen).entries()].toSorted(([a], [b]) => a.localeCompare(b))
}

Deno.test('subject ref - the array of a response has the origin root, and a model of the document has the origin document', () => {
  assertEquals(toSubjectRefs(document), [
    ['Cake', 'document'],
    ['GetApiCakesResponse', 'root']
  ])
})

Deno.test('subject ref - the document that extractInlineSchemas wrote gives the same answers', () => {
  const written = extractInlineSchemas({ document }).document

  assertEquals(toSubjectRefs(written), toSubjectRefs(document))
})
