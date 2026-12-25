import { assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as v from 'valibot'
import { toEnrichmentDefaults } from '@/run/toEnrichmentDefaults.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'

const okResponse = { responses: { '200': { description: 'ok' } } }

// `JSON.parse` keeps `__proto__` as an own key, as a document read from a file does.
const doc: OpenAPIV3.Document & { webhooks?: Record<string, OpenAPIV3.PathItemObject> } =
  JSON.parse(
    JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'T', version: '1' },
      paths: { '/pets': { get: okResponse } },
      webhooks: { newPet: { post: okResponse } },
      components: { schemas: { Pet: { type: 'object' } } }
    })
      .replace('"/pets"', '"__proto__":{"get":' + JSON.stringify(okResponse) + '},"/pets"')
      .replace('"newPet"', '"__proto__":{"post":' + JSON.stringify(okResponse) + '},"newPet"')
      .replace('"Pet"', '"__proto__":{"type":"object"},"Pet"')
  )

const subjectSchema = v.object({
  subject: v.optional(v.object({ label: v.optional(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})
type SubjectEnrichment = v.InferOutput<typeof subjectSchema>

const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  operations: toOasOperationEntry<SubjectEnrichment>({
    id: 'operations',
    toEnrichmentSchema: () => subjectSchema,
    transform: () => {},
    toEnrichmentDefaults: ({ operation }) => ({
      subject: { label: `${operation.method} ${operation.path}` },
      generator: undefined,
      stack: undefined
    })
  }),
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  webhooks: toWebhookEntry<SubjectEnrichment>({
    id: 'webhooks',
    toEnrichmentSchema: () => subjectSchema,
    transform: () => {},
    toEnrichmentDefaults: ({ webhook }) => ({
      subject: { label: `${webhook.method} ${webhook.name}` },
      generator: undefined,
      stack: undefined
    })
  }),
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  models: toModelEntry<SubjectEnrichment>({
    id: 'models',
    toEnrichmentSchema: () => subjectSchema,
    transform: () => {},
    toEnrichmentDefaults: ({ ref }) => ({
      subject: { label: `model ${ref.refName}` },
      generator: undefined,
      stack: undefined
    })
  })
})

const toDefaults = () =>
  toEnrichmentDefaults({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: doc },
    settings: undefined,
    toGeneratorConfigMap: generators,
    stackTrail: new StackTrail(['TEST']),
    silent: true
  })

const expected = {
  operations: JSON.parse(
    '{"__proto__":{"get":{"main":{"label":"get __proto__"}}},"/pets":{"get":{"main":{"label":"get /pets"}}}}'
  ),
  webhooks: JSON.parse(
    '{"__proto__":{"post":{"main":{"label":"post __proto__"}}},"newPet":{"post":{"main":{"label":"post newPet"}}}}'
  ),
  models: JSON.parse(
    '{"__proto__":{"main":{"label":"model __proto__"}},"Pet":{"main":{"label":"model Pet"}}}'
  )
}

Deno.test('toEnrichmentDefaults - a subject named __proto__ is an own key', () => {
  const result = toDefaults()

  assertEquals(result.parseIssues, [])
  assertEquals(JSON.stringify(result.enrichmentDefaults), JSON.stringify(expected))
})

// Deno removes the `__proto__` accessor of `Object.prototype` and Node.js and
// workerd keep it, so the test installs it for its length.
Deno.test(
  'toEnrichmentDefaults - a subject named __proto__ is an own key where the runtime has the accessor',
  () => {
    const before = Object.getOwnPropertyDescriptor(Object.prototype, '__proto__')
    const namesBefore = Object.getOwnPropertyNames(Object.prototype)

    Object.defineProperty(Object.prototype, '__proto__', {
      configurable: true,
      get() {
        return Object.getPrototypeOf(this)
      },
      set(prototype) {
        Object.setPrototypeOf(this, prototype)
      }
    })

    try {
      const result = toDefaults()

      assertEquals(result.parseIssues, [])
      assertEquals(JSON.stringify(result.enrichmentDefaults), JSON.stringify(expected))
      assertEquals(
        Object.getOwnPropertyNames(Object.prototype).filter(
          name => name !== '__proto__' && !namesBefore.includes(name)
        ),
        []
      )
    } finally {
      Object.getOwnPropertyNames(Object.prototype)
        .filter(name => !namesBefore.includes(name))
        .forEach(name => Reflect.deleteProperty(Object.prototype, name))

      if (before) {
        Object.defineProperty(Object.prototype, '__proto__', before)
      }
    }
  }
)
