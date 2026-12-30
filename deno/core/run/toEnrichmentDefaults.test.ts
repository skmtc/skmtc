import { assertEquals } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import * as v from 'valibot'
import { toEnrichmentDefaults } from './toEnrichmentDefaults.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import { nothing, Present } from '@/dsl/Nothing.ts'
import { setting } from '@/enrichments/setting.ts'

const doc: OpenAPIV3.Document = {
  openapi: '3.0.0',
  info: { title: 'T', version: '1' },
  paths: {
    '/pets': {
      get: { responses: { '200': { description: 'ok' } } },
      post: { responses: { '200': { description: 'ok' } } }
    },
    '/owners': {
      get: { responses: { '200': { description: 'ok' } } }
    }
  },
  components: { schemas: { Pet: { type: 'object' }, Owner: { type: 'object' } } }
}

const opSchema = v.object({
  subject: v.optional(v.object({ title: v.optional(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})
type OpEnrichment = v.InferOutput<typeof opSchema>

const modelSchema = v.object({
  subject: v.optional(v.object({ note: v.optional(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})
type ModelEnrichment = v.InferOutput<typeof modelSchema>

const generators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // A POST-only form generator that seeds a title from the operation.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  forms: toOasOperationEntry<OpEnrichment>({
    id: 'forms',
    toEnrichmentSchema: () => opSchema,
    isSupported: ({ operation }) => operation.method === 'post',
    transform: () => {},
    toEnrichmentDefaults: ({ operation }) => ({
      subject: { title: `Form for ${operation.method} ${operation.path}` },
      generator: undefined,
      stack: undefined
    })
  }),
  // Advertises no defaults — must be omitted from the result entirely.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'no-defaults': toOasOperationEntry({
    id: 'no-defaults',
    toEnrichmentSchema: () => opSchema,
    transform: () => {}
  }),
  // Has the hook but returns `undefined` for every operation — also omitted.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'empty-defaults': toOasOperationEntry<OpEnrichment>({
    id: 'empty-defaults',
    toEnrichmentSchema: () => opSchema,
    transform: () => {},
    toEnrichmentDefaults: () => undefined
  }),
  // A model generator seeds every model.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  models: toModelEntry<ModelEnrichment>({
    id: 'models',
    toEnrichmentSchema: () => modelSchema,
    transform: () => {},
    toEnrichmentDefaults: ({ ref }) => ({
      subject: { note: `model ${ref.refName}` },
      generator: undefined,
      stack: undefined
    })
  }),
  // A model generator that supports only `Pet` — seeds only its
  // isSupported subjects.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'pet-only-models': toModelEntry<ModelEnrichment>({
    id: 'pet-only-models',
    toEnrichmentSchema: () => modelSchema,
    isSupported: ({ ref }) => ref.refName === 'Pet',
    transform: () => {},
    toEnrichmentDefaults: ({ ref }) => ({
      subject: { note: `model ${ref.refName}` },
      generator: undefined,
      stack: undefined
    })
  })
})

Deno.test('toEnrichmentDefaults', async t => {
  const result = toEnrichmentDefaults({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: doc },
    settings: undefined,
    toGeneratorConfigMap: generators,
    stackTrail: new StackTrail(['TEST']),
    silent: true
  })

  await t.step('parses without issues', () => {
    assertEquals(result.parseIssues, [])
  })

  await t.step(
    'an operation generator seeds only its isSupported subjects, keyed [path][method].main',
    () => {
      assertEquals(result.enrichmentDefaults['forms'], {
        '/pets': { post: { main: { title: 'Form for post /pets' } } }
      })
    }
  )

  await t.step('a model generator seeds every model, keyed [refName].main', () => {
    assertEquals(result.enrichmentDefaults['models'], {
      Pet: { main: { note: 'model Pet' } },
      Owner: { main: { note: 'model Owner' } }
    })
  })

  await t.step('a model generator seeds only its isSupported subjects', () => {
    assertEquals(result.enrichmentDefaults['pet-only-models'], {
      Pet: { main: { note: 'model Pet' } }
    })
  })

  await t.step('a generator without toEnrichmentDefaults is omitted', () => {
    assertEquals('no-defaults' in result.enrichmentDefaults, false)
  })

  await t.step('a generator whose hook returns undefined is omitted', () => {
    assertEquals('empty-defaults' in result.enrichmentDefaults, false)
  })
})

const settingSchema = v.object({
  subject: setting(v.object({ title: setting(v.string()), note: setting(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})
type SettingEnrichment = v.InferOutput<typeof settingSchema>

const settingGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  settings: toModelEntry<SettingEnrichment>({
    id: 'settings',
    toEnrichmentSchema: () => settingSchema,
    transform: () => {},
    toEnrichmentDefaults: ({ ref }) => ({
      subject:
        ref.refName === 'Pet' ? new Present({ title: new Present('Pet'), note: nothing }) : nothing,
      generator: undefined,
      stack: undefined
    })
  })
})

Deno.test('toEnrichmentDefaults - a Maybe is written as its value, and nothing as no key', () => {
  const { enrichmentDefaults } = toEnrichmentDefaults({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: doc },
    settings: undefined,
    toGeneratorConfigMap: settingGenerators,
    stackTrail: new StackTrail(['TEST']),
    silent: true
  })

  assertEquals(enrichmentDefaults, { settings: { Pet: { main: { title: 'Pet' } } } })
})

const webhookSchema = v.object({
  subject: v.optional(v.object({ label: v.optional(v.string()) })),
  generator: v.undefined(),
  stack: v.undefined()
})
type WebhookEnrichment = v.InferOutput<typeof webhookSchema>

// 3.1 webhooks riding the OAS input — the webhook arm seeds defaults keyed by
// `[name][method].main`, mirroring the operation arm with the webhook name in
// the `path` slot.
const webhookDoc: OpenAPIV3.Document & {
  webhooks?: Record<string, OpenAPIV3.PathItemObject>
} = {
  openapi: '3.0.3',
  info: { title: 'T', version: '1' },
  paths: {},
  webhooks: {
    newPet: { post: { responses: { '200': { description: 'ok' } } } },
    petUpdated: { put: { responses: { '200': { description: 'ok' } } } }
  }
}

const webhookGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // POST-only handler seeds a label from the webhook name.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  handlers: toWebhookEntry<WebhookEnrichment>({
    id: 'handlers',
    toEnrichmentSchema: () => webhookSchema,
    isSupported: ({ webhook }) => webhook.method === 'post',
    transform: () => {},
    toEnrichmentDefaults: ({ webhook }) => ({
      subject: { label: `Handle ${webhook.name}` },
      generator: undefined,
      stack: undefined
    })
  }),
  // Advertises no defaults — must be omitted from the result entirely.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'no-defaults-webhook': toWebhookEntry({
    id: 'no-defaults-webhook',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  })
})

Deno.test('toEnrichmentDefaults - webhook arm', async t => {
  const result = toEnrichmentDefaults({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: webhookDoc },
    settings: undefined,
    toGeneratorConfigMap: webhookGenerators,
    stackTrail: new StackTrail(['TEST']),
    silent: true
  })

  await t.step('parses without issues', () => {
    assertEquals(result.parseIssues, [])
  })

  await t.step(
    'a webhook generator seeds only its isSupported webhooks, keyed [name][method].main',
    () => {
      assertEquals(result.enrichmentDefaults['handlers'], {
        newPet: { post: { main: { label: 'Handle newPet' } } }
      })
    }
  )

  await t.step('a webhook generator without toEnrichmentDefaults is omitted', () => {
    assertEquals('no-defaults-webhook' in result.enrichmentDefaults, false)
  })
})

const variantGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // A generator that seeds a second variant for the POST: two commands for one operation.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  commands: toOasOperationEntry<OpEnrichment>({
    id: 'commands',
    toEnrichmentSchema: () => opSchema,
    isSupported: ({ operation, variant }) => operation.path === '/pets' && variant !== 'refused',
    transform: () => {},
    // `main` is not named for the POST: the seed has it all the same.
    toVariants: ({ operation }) =>
      operation.method === 'post' ? ['adopt', 'refused', 'silent'] : ['main'],
    toEnrichmentDefaults: ({ operation, variant }) =>
      variant === 'silent'
        ? undefined
        : { subject: { title: `${variant} ${operation.method}` }, generator: undefined, stack: undefined }
  }),
  // A generator with a leaf for a named variant and none for `main`: the subject has no seed.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'no-main': toModelEntry<ModelEnrichment>({
    id: 'no-main',
    toEnrichmentSchema: () => modelSchema,
    isSupported: ({ ref }) => ref.refName === 'Pet',
    transform: () => {},
    toVariants: () => ['main', 'short'],
    toEnrichmentDefaults: ({ variant }) =>
      variant === 'main' ? undefined : { subject: { note: variant }, generator: undefined, stack: undefined }
  }),
  // A `toVariants` that fails for each model that the entry does not support: it is not asked for them.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'supported-only': toModelEntry<ModelEnrichment>({
    id: 'supported-only',
    toEnrichmentSchema: () => modelSchema,
    isSupported: ({ ref }) => ref.refName === 'Pet',
    transform: () => {},
    toVariants: ({ ref }) => {
      if (ref.refName !== 'Pet') {
        throw new Error('not a pet')
      }

      return ['short']
    },
    toEnrichmentDefaults: ({ variant }) => ({ subject: { note: variant }, generator: undefined, stack: undefined })
  }),
  // A hook that throws: the subject is seeded as `main` only.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  throwing: toModelEntry<ModelEnrichment>({
    id: 'throwing',
    toEnrichmentSchema: () => modelSchema,
    isSupported: ({ ref }) => ref.refName === 'Pet',
    transform: () => {},
    toVariants: () => {
      throw new Error('no variants')
    },
    toEnrichmentDefaults: ({ variant }) => ({ subject: { note: variant }, generator: undefined, stack: undefined })
  }),
  // A name that is not a variant name: the subject is seeded as `main` only.
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  'wrong-name': toModelEntry<ModelEnrichment>({
    id: 'wrong-name',
    toEnrichmentSchema: () => modelSchema,
    isSupported: ({ ref }) => ref.refName === 'Pet',
    transform: () => {},
    toVariants: () => ['short', 'lineItems'],
    toEnrichmentDefaults: ({ variant }) => ({ subject: { note: variant }, generator: undefined, stack: undefined })
  })
})

Deno.test('toEnrichmentDefaults - toVariants', async t => {
  const { enrichmentDefaults, parseIssues } = toEnrichmentDefaults({
    traceId: 'trace',
    spanId: 'span',
    document: { type: 'oas', value: doc },
    settings: undefined,
    toGeneratorConfigMap: variantGenerators,
    stackTrail: new StackTrail(['TEST']),
    silent: true
  })

  await t.step('each variant the entry names has its own leaf, in the order the entry gives', () => {
    assertEquals(enrichmentDefaults['commands'], {
      '/pets': {
        get: { main: { title: 'main get' } },
        // `refused` is not supported and `silent` has no leaf: both are left out.
        post: { main: { title: 'main post' }, adopt: { title: 'adopt post' } }
      }
    })
    assertEquals(Object.keys(Object(enrichmentDefaults['commands'])['/pets'].post), ['main', 'adopt'])
  })

  await t.step('a subject with no leaf for main has no seed: a config needs main, and core makes none up', () => {
    assertEquals('no-main' in enrichmentDefaults, false)
  })

  await t.step('toVariants is asked only for a subject that has a seed as main', () => {
    assertEquals(enrichmentDefaults['supported-only'], { Pet: { main: { note: 'main' }, short: { note: 'short' } } })
    // The trap: a throw for `Owner`, which the entry does not support, would be an issue of the run.
    assertEquals(parseIssues.filter(issue => JSON.stringify(issue).includes('supported-only')), [])
  })

  await t.step('an entry with toVariants reports supportsVariant, unless it sets the flag', () => {
    const named = { id: 'x', toEnrichmentSchema: () => modelSchema, transform: () => {}, toVariants: () => ['short'] }

    assertEquals(toModelEntry<ModelEnrichment>(named).supportsVariant(), true)
    assertEquals(toModelEntry<ModelEnrichment>({ ...named, supportsVariant: () => false }).supportsVariant(), false)
    assertEquals(toModelEntry<ModelEnrichment>({ ...named, toVariants: undefined }).supportsVariant(), false)
  })

  await t.step('a toVariants that throws seeds main only', () => {
    assertEquals(enrichmentDefaults['throwing'], { Pet: { main: { note: 'main' } } })
  })

  await t.step('a name that is not a variant name seeds main only, with an issue that names it', () => {
    assertEquals(enrichmentDefaults['wrong-name'], { Pet: { main: { note: 'main' } } })
    assertEquals(
      parseIssues.some(issue => JSON.stringify(issue).includes('not valid: lineItems')),
      true
    )
  })
})
