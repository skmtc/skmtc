/**
 * Core reads the enrichments of a subject beside where it assembles the
 * subject's settings: it finds the values from the generator's id, the
 * subject and the variant, and parses them with the schema of the entry.
 * A projection only gets the result.
 *
 * Uses neutral doubles only (MockFile / MockDefinition / MockImport /
 * IdentifierBase): core tests stay language-agnostic.
 */

import { assertEquals, assertThrows } from '@std/assert'
import * as log from '@std/log'
import * as v from 'valibot'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import type { Lang } from '@/dsl/Lang.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toWebhookProjectionBase } from '@/dsl/webhook/toWebhookProjectionBase.ts'
import { toRefParts } from '@/helpers/refFns.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasWebhook } from '@/oas/webhook/Webhook.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import type { ClientSettings } from '@/types/Settings.ts'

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

const ID = '@test/labels'

const schema = v.object({
  subject: v.optional(v.object({ label: v.string() })),
  generator: v.optional(v.object({ prefix: v.string() })),
  stack: v.unknown()
})

type LabelEnrichments = v.InferOutput<typeof schema>

const toName = (enrichments: LabelEnrichments) => enrichments.subject?.label ?? 'none'

const Model = toModelProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: ID,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments }) => `@/models/${toName(enrichments)}.ts`
})

const Operation = toOasOperationProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: ID,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments }) => `@/operations/${toName(enrichments)}.ts`
})

const Webhook = toWebhookProjectionBase<LabelEnrichments>(NeutralSnippet, {
  id: ID,
  toIdentifierName: ({ enrichments }) => toName(enrichments),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ enrichments }) => `@/webhooks/${toName(enrichments)}.ts`
})

const operation = new OasOperation({ path: '/pets', method: 'get', pathItem: undefined, responses: {} })
const webhook = new OasWebhook({ name: 'petAdded', method: 'post', pathItem: undefined, responses: {} })
const pet = toRefParts({ $ref: '#/components/schemas/Pet' })

const toContext = (enrichments: ClientSettings['enrichments'], ids: readonly string[] = [ID]) =>
  new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings: { enrichments },
    // An unconfigured named logger has no handlers, so it is silent.
    logger: log.getLogger('enrichments-test-silent'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf(ids, { [ID]: schema })
  })

Deno.test('enrichments - a subject with no values gets empty scopes', () => {
  assertEquals(toContext(undefined).toModelEnrichments({ ref: pet, projection: Model }), {
    subject: undefined,
    generator: undefined,
    stack: undefined
  })
})

Deno.test('enrichments - each kind of subject is read at its own place, with the generator and stack scopes', () => {
  const context = toContext({
    _stack: { shared: true },
    [ID]: {
      _generator: { prefix: 'Api' },
      Pet: { main: { label: 'model' } },
      '/pets': { get: { main: { label: 'operation' } } },
      petAdded: { post: { main: { label: 'webhook' } } }
    }
  })
  const scopes = { generator: { prefix: 'Api' }, stack: { shared: true } }

  assertEquals(context.toModelEnrichments({ ref: pet, projection: Model }), {
    subject: { label: 'model' },
    ...scopes
  })
  assertEquals(context.toOperationEnrichments({ operation, projection: Operation }), {
    subject: { label: 'operation' },
    ...scopes
  })
  assertEquals(context.toWebhookEnrichments({ webhook, projection: Webhook }), {
    subject: { label: 'webhook' },
    ...scopes
  })
})

Deno.test('enrichments - each variant has its own values, and the default is main', () => {
  const context = toContext({ [ID]: { Pet: { main: { label: 'plain' }, short: { label: 'brief' } } } })

  assertEquals(context.toModelEnrichments({ ref: pet, projection: Model }).subject, { label: 'plain' })
  assertEquals(
    context.toModelEnrichments({ ref: pet, projection: Model, variant: 'short' }).subject,
    { label: 'brief' }
  )
})

Deno.test('enrichments - a ref that is no component is read at its whole pointer', () => {
  // The trap: `refName` alone is `Pet` here too.
  const deep = toRefParts({ $ref: '#/components/schemas/Shop/properties/Pet' })
  const context = toContext({
    [ID]: {
      Pet: { main: { label: 'component' } },
      '#/components/schemas/Shop/properties/Pet': { main: { label: 'deep' } }
    }
  })

  assertEquals(context.toModelEnrichments({ ref: deep, projection: Model }).subject, { label: 'deep' })
})

Deno.test('enrichments - the settings of each kind are assembled from the enrichments', () => {
  const context = toContext({
    [ID]: {
      Pet: { main: { label: 'model' } },
      '/pets': { get: { main: { label: 'operation' } } },
      petAdded: { post: { main: { label: 'webhook' } } }
    }
  })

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

Deno.test('enrichments - with no entry for the generator, the read fails and names the id', () => {
  const context = toContext(undefined, ['@test/other'])

  assertThrows(
    () => context.toModelEnrichments({ ref: pet, projection: Model }),
    Error,
    `No entry in the stack has the id '${ID}'`
  )
})
