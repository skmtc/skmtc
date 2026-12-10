import { assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { toArtifacts } from '@/run/toArtifacts.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'

// A document without `paths` still generates its webhooks. A 3.0 document
// records one MISSING_PATHS warning; 3.1 and 3.2 make `paths` optional and
// record none.

// `paths` is required by the document type; these documents leave it out or
// set it to null on purpose.
const toDocument = (openapi: string, paths: 'missing' | 'null'): OpenAPIV3.Document =>
  JSON.parse(
    JSON.stringify({
      openapi,
      info: { title: 'Test API', version: '1.0.0' },
      ...(paths === 'null' ? { paths: null } : {}),
      webhooks: {
        newPet: { post: { responses: { '200': { description: 'ok' } } } }
      }
    })
  )

const expectedIssues = {
  '3.0.3': [{ level: 'warning', type: 'MISSING_PATHS', location: 'parse:paths' }],
  '3.1.0': [],
  '3.2.0': []
}

for (const [openapi, issues] of Object.entries(expectedIssues)) {
  for (const paths of ['missing', 'null'] as const) {
    Deno.test(`toArtifacts - ${openapi} document with paths ${paths} generates its webhooks`, () => {
      const seen: string[] = []

      const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
        // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
        'webhook-seen': toWebhookEntry({
          id: 'webhook-seen',
          toEnrichmentSchema: () => emptyEnrichmentSchema,
          transform: ({ webhook }) => {
            seen.push(`${webhook.method} ${webhook.name}`)
          }
        })
      })

      const result = toArtifacts({
        traceId: 'trace',
        spanId: 'span',
        document: { type: 'oas', value: toDocument(openapi, paths) },
        settings: undefined,
        toGeneratorConfigMap: generators,
        startAt: Date.now(),
        silent: true,
        stackTrail: new StackTrail([])
      })

      assertEquals(seen, ['post newPet'])
      assertEquals(
        result.manifest.parseIssues.map(({ level, type, location }) => ({ level, type, location })),
        issues
      )
    })
  }
}
