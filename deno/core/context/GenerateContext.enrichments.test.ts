/**
 * The entry of a generator gives its enrichments. `toEnrichments`, which the
 * factory makes, knows where its kind of subject has its values. The context
 * reads and parses them (`parseEnrichments`). Core asks the entry where it
 * assembles the settings, and a projection only gets the result.
 *
 * Uses neutral doubles only (MockFile / MockDefinition / MockImport /
 * IdentifierBase): core tests stay language-agnostic.
 */

import { nothing } from '@/dsl/Nothing.ts'
import { assertEquals, assertThrows } from '@std/assert'
import * as log from '@std/log'
import * as v from 'valibot'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { toWebhookProjectionBase } from '@/dsl/webhook/toWebhookProjectionBase.ts'
import { toRefParts } from '@/helpers/refFns.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasWebhook } from '@/oas/webhook/Webhook.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import type { GeneratorEntry } from '@/types/GeneratorType.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import { fillers } from '@/testing/mod.ts'

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) => new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

const MODELS = '@test/models'
const OPERATIONS = '@test/operations'
const WEBHOOKS = '@test/webhooks'

const schema = v.object({
  subject: v.optional(v.object({ label: v.string() })),
  generator: v.optional(v.object({ prefix: v.string() })),
  stack: v.unknown()
})

type LabelEnrichments = v.InferOutput<typeof schema>

const toName = (enrichments: LabelEnrichments) => enrichments.subject?.label ?? 'none'

const Model = toModelProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: MODELS,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments, toWorkspacePath }) => toWorkspacePath(`@/models/${toName(enrichments)}.ts`)
})

const Operation = toOasOperationProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: OPERATIONS,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments, toWorkspacePath }) => toWorkspacePath(`@/operations/${toName(enrichments)}.ts`)
})

const Webhook = toWebhookProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: WEBHOOKS,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments, toWorkspacePath }) => toWorkspacePath(`@/webhooks/${toName(enrichments)}.ts`)
})

const modelEntry = toModelEntry({ id: MODELS, toEnrichmentSchema: () => schema, transform: () => {} })
const operationEntry = toOasOperationEntry({
  id: OPERATIONS,
  toEnrichmentSchema: () => schema,
  transform: () => {}
})
const webhookEntry = toWebhookEntry({ id: WEBHOOKS, toEnrichmentSchema: () => schema, transform: () => {} })

const operation = new OasOperation({ ...fillers.OasOperation, path: '/pets', method: 'get', pathItem: nothing, responses: {} })
const webhook = new OasWebhook({ ...fillers.OasWebhook, name: 'petAdded', method: 'post', pathItem: nothing, responses: {} })
const pet = toRefParts({ $ref: '#/components/schemas/Pet' })

const toContext = (
  enrichments: ClientSettings['enrichments'],
  entries: GeneratorEntry<unknown>[] = [modelEntry, operationEntry, webhookEntry]
) =>
  new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings: { enrichments },
    // An unconfigured named logger has no handlers, so it is silent.
    logger: log.getLogger('enrichments-test-silent'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf([], {}, entries)
  })

const labels = {
  [MODELS]: { Pet: { main: { label: 'model' } } },
  [OPERATIONS]: { '/pets': { get: { main: { label: 'operation' } } } },
  [WEBHOOKS]: { petAdded: { post: { main: { label: 'webhook' } } } }
}

Deno.test('enrichments - a subject with no values gets empty scopes', () => {
  const context = toContext(undefined)

  assertEquals(modelEntry.toEnrichments({ context, ref: pet, variant: 'main' }), {
    subject: undefined,
    generator: undefined,
    stack: undefined
  })
})

Deno.test('enrichments - each kind of entry reads its subject at its own place, with the generator and stack scopes', () => {
  const context = toContext({
    _stack: { shared: true },
    [MODELS]: { _generator: { prefix: 'M' }, ...labels[MODELS] },
    [OPERATIONS]: { _generator: { prefix: 'O' }, ...labels[OPERATIONS] },
    [WEBHOOKS]: { _generator: { prefix: 'W' }, ...labels[WEBHOOKS] }
  })
  const variant = 'main'

  assertEquals(modelEntry.toEnrichments({ context, ref: pet, variant }), {
    subject: { label: 'model' },
    generator: { prefix: 'M' },
    stack: { shared: true }
  })
  assertEquals(operationEntry.toEnrichments({ context, operation, variant }), {
    subject: { label: 'operation' },
    generator: { prefix: 'O' },
    stack: { shared: true }
  })
  assertEquals(webhookEntry.toEnrichments({ context, webhook, variant }), {
    subject: { label: 'webhook' },
    generator: { prefix: 'W' },
    stack: { shared: true }
  })
})

Deno.test('enrichments - each variant has its own values', () => {
  const context = toContext({ [MODELS]: { Pet: { main: { label: 'plain' }, short: { label: 'brief' } } } })
  const toLabel = (variant: string) =>
    modelEntry.toEnrichments({ context, ref: pet, variant }).subject?.label

  assertEquals([toLabel('main'), toLabel('short')], ['plain', 'brief'])
})

Deno.test('enrichments - a ref that is no component is read at its whole pointer', () => {
  // The trap: `refName` alone is `Pet` here too.
  const pointer = '#/components/schemas/Shop/properties/Pet'
  const context = toContext({
    [MODELS]: { Pet: { main: { label: 'component' } }, [pointer]: { main: { label: 'deep' } } }
  })
  const ref = toRefParts({ $ref: pointer })

  assertEquals(modelEntry.toEnrichments({ context, ref, variant: 'main' }).subject, { label: 'deep' })
})

Deno.test('enrichments - the settings of each kind are assembled from the enrichments of its entry', () => {
  const context = toContext(labels)

  const settings = [
    context.toModelContentSettings({ ref: pet, projection: Model }),
    context.toOperationContentSettings({ operation, projection: Operation }),
    context.toWebhookContentSettings({ webhook, projection: Webhook })
  ]

  assertEquals(
    settings.map(({ identifier, exportPath, enrichments }) => [identifier.name, exportPath, enrichments.subject]),
    [
      ['model', '@/models/model.generated.ts', { label: 'model' }],
      ['operation', '@/operations/operation.generated.ts', { label: 'operation' }],
      ['webhook', '@/webhooks/webhook.generated.ts', { label: 'webhook' }]
    ]
  )
})

Deno.test('enrichments - with no entry for the generator, the settings fail and name the id', () => {
  const context = toContext(undefined, [operationEntry])

  assertThrows(
    () => context.toModelContentSettings({ ref: pet, projection: Model }),
    Error,
    `No entry in the stack has the id '${MODELS}'`
  )
})

Deno.test('enrichments - a projection of another kind than the entry of its generator is refused', () => {
  // An entry knows the place of the values of its own kind only, so each kind
  // of settings checks the entry it found.
  const toOtherEntry = (id: string) =>
    id === OPERATIONS
      ? toModelEntry({ id, toEnrichmentSchema: () => schema, transform: () => {} })
      : toOasOperationEntry({ id, toEnrichmentSchema: () => schema, transform: () => {} })
  const context = toContext(undefined, [MODELS, OPERATIONS, WEBHOOKS].map(toOtherEntry))

  assertThrows(
    () => context.toModelContentSettings({ ref: pet, projection: Model }),
    Error,
    `A projection of '${MODELS}' has the type 'model', and the entry of '${MODELS}' has the type 'oasOperation'`
  )
  assertThrows(
    () => context.toOperationContentSettings({ operation, projection: Operation }),
    Error,
    `A projection of '${OPERATIONS}' has the type 'oasOperation', and the entry of '${OPERATIONS}' has the type 'model'`
  )
  assertThrows(
    () => context.toWebhookContentSettings({ webhook, projection: Webhook }),
    Error,
    `A projection of '${WEBHOOKS}' has the type 'webhook', and the entry of '${WEBHOOKS}' has the type 'oasOperation'`
  )
})

Deno.test('an insert is held to the isSupported of the projection\'s generator, for each kind of subject', () => {
  const never = () => false
  const context = toContext(undefined, [
    toModelEntry({ id: MODELS, toEnrichmentSchema: () => schema, isSupported: never, transform: () => {} }),
    toOasOperationEntry({ id: OPERATIONS, toEnrichmentSchema: () => schema, isSupported: never, transform: () => {} }),
    toWebhookEntry({ id: WEBHOOKS, toEnrichmentSchema: () => schema, isSupported: never, transform: () => {} })
  ])

  assertThrows(
    () => context.toModelContentSettings({ ref: pet, projection: Model }),
    Error,
    `Insert of a projection of '${MODELS}' for model 'Pet' (variant 'main'): the isSupported of '${MODELS}' rejects this subject`
  )
  assertThrows(
    () => context.toOperationContentSettings({ operation, projection: Operation }),
    Error,
    `Insert of a projection of '${OPERATIONS}' for GET /pets (variant 'main')`
  )
  assertThrows(
    () => context.toWebhookContentSettings({ webhook, projection: Webhook }),
    Error,
    `Insert of a projection of '${WEBHOOKS}' for webhook 'petAdded' (POST) (variant 'main')`
  )
})

Deno.test('isSupported gets the variant of the insert, and an entry with no isSupported takes each subject', () => {
  const asked: string[] = []
  const context = toContext(undefined, [
    toModelEntry({
      id: MODELS,
      toEnrichmentSchema: () => schema,
      isSupported: ({ ref, variant }) => {
        asked.push(`${ref.refName} ${variant}`)
        return true
      },
      transform: () => {}
    }),
    operationEntry
  ])

  context.toModelContentSettings({ ref: pet, projection: Model })
  context.toModelContentSettings({ ref: pet, projection: Model, variant: 'admin' })
  context.toOperationContentSettings({ operation, projection: Operation })

  assertEquals(asked, ['Pet main', 'Pet admin'])
})
