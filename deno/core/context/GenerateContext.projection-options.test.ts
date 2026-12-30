import { nothing } from '@/dsl/Nothing.ts'
import type { ToWorkspacePath } from '@/types/WorkspacePath.ts'
/**
 * End-to-end engine smoke for caller options (`ProjectionOptions`).
 *
 * A model projection declares `{ suffix: string }` options and folds them
 * into its identifier name. An operation projection inserts it twice with
 * different options. Both definitions must land, each carrying its own
 * options; a peer that forgets the fold must fail the integrity check; keys
 * beyond `noExport` / `variant` / `options` must never reach the engine;
 * and the call surface must follow what each peer declares.
 *
 * Uses neutral doubles only (MockFile / MockDefinition / MockImport /
 * IdentifierBase) — core tests stay language-agnostic.
 */

import { normalizeWorkspacePath } from '@/helpers/normalizeWorkspacePath.ts'
import {
  assertEquals,
  assertExists,
  assertInstanceOf,
  assertStrictEquals,
  assertThrows
} from '@std/assert'
import * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { CodeFileBase } from '@/dsl/CodeFileBase.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toWebhookProjectionBase } from '@/dsl/webhook/toWebhookProjectionBase.ts'
import { OasWebhook } from '@/oas/webhook/Webhook.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import type { GeneratedValue } from '@/dsl/GeneratedValue.ts'
import type { OasOperationProjection } from '@/dsl/operation/oas/types.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { GenerateContextType, InsertModelOptions } from '@/context/generateTypes.ts'
import type { RefName } from '@/types/RefName.ts'
import { toSchemaComponentRef, type RefParts } from '@/helpers/refFns.ts'
import { fillers } from '@/testing/mod.ts'

// An unconfigured named logger has no handlers, so it is silent.
const mockLogger: log.Logger = log.getLogger('projection-options-test-silent')

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

const pet = toSchemaComponentRef('Pet' as RefName)

/** The generators whose models the handler inserts. */
const PEER_IDS = [
  '@test/pet',
  '@test/forgetful',
  '@test/plain',
  '@test/maybe'
]

const PEER_ENTRIES = [
  toOasOperationEntry({
    id: '@test/forgetful-operation',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  }),
  toWebhookEntry({
    id: '@test/forgetful-webhook',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: () => {}
  })
]

type PetOptions = { suffix: string }

const PetBase = toModelProjectionBase<Enrichments, IdentifierType, PetOptions>(NeutralSnippet, {
  id: '@test/pet',
  toIdentifierName: ({ ref, options }) => `${ref.refName}${options.suffix}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, options, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}${options.suffix}.ts`)
})

class PetModel extends PetBase {
  override toString() {
    return `{ kind: '${this.options.suffix}' }`
  }
}

/** Reads its options but never folds them into its name. */
const ForgetfulBase = toModelProjectionBase<Enrichments, IdentifierType, PetOptions>(
  NeutralSnippet,
  {
    id: '@test/forgetful',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.ts`)
  }
)

class ForgetfulModel extends ForgetfulBase {
  override toString() {
    return `{ kind: '${this.options.suffix}' }`
  }
}

const PlainBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: '@test/plain',
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.ts`)
})

class PlainModel extends PlainBase {
  override toString() {
    return '{}'
  }
}

const MaybeBase = toModelProjectionBase<Enrichments, IdentifierType, PetOptions | undefined>(
  NeutralSnippet,
  {
    id: '@test/maybe',
    toIdentifierName: ({ ref, options }) => `${ref.refName}${options?.suffix ?? ''}`,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.ts`)
  }
)

class MaybeModel extends MaybeBase {
  override toString() {
    return '{}'
  }
}

const HandlerBase = toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
  id: '@test/handler',
  toIdentifierName: () => 'handler',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/handlers/handler.ts')
})

class HandlerProjection extends HandlerBase {
  input = this.insert({ projection: PetModel, ref: pet, options: { suffix: 'Input' } })
  output = this.insert({ projection: PetModel, ref: pet, options: { suffix: 'Output' } })

  override toString() {
    return `(${this.input.toName()}) => ${this.output.toName()}`
  }
}

/** What the `toExportPath` of the forgetful subjects reads. */
type ForgetfulPathArgs = {
  toWorkspacePath: ToWorkspacePath
}

/** An OAS operation and a webhook that forget the fold too. */
const forgetfulSubject = {
  toIdentifierName: () => 'forgetful',
  toIdentifierType: (): IdentifierType => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }: ForgetfulPathArgs) => toWorkspacePath('@/subjects/forgetful.ts'),
  toEnrichmentSchema: () => emptyEnrichmentSchema
}

class ForgetfulOperation extends toOasOperationProjectionBase<
  Enrichments,
  IdentifierType,
  PetOptions
>(NeutralSnippet, { ...forgetfulSubject, id: '@test/forgetful-operation' }) {}

class ForgetfulWebhook extends toWebhookProjectionBase<Enrichments, IdentifierType, PetOptions>(
  NeutralSnippet,
  { ...forgetfulSubject, id: '@test/forgetful-webhook' }
) {}

/** A non-literal trailing argument carrying a key the helper must not forward. */
const bag: InsertModelOptions = { destinationPath: normalizeWorkspacePath('@/somewhere/else.ts') }

// Its own base: a projection has the id that its base states.
class LeakyHandler extends toOasOperationProjectionBase<Enrichments>(NeutralSnippet, {
  id: '@test/leaky-handler',
  toIdentifierName: () => 'handler',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/handlers/leaky.ts')
}) {
  peer = this.insert({ projection: PlainModel, ref: pet, ...bag })

  override toString() {
    return `() => ${this.peer.toName()}`
  }
}

const buildContext = <V extends GeneratedValue>(
  projection: OasOperationProjection<V, Enrichments>
) => {
  const doc = new OasDocument({
    openapi: '3.0.0',
    info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
    operations: [
      new OasOperation({ ...fillers.OasOperation, path: '/pets', method: 'post', pathItem: nothing, responses: {} })
    ]
  })

  const entry = toOasOperationEntry({
    id: projection.id,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: ({ context, operation, variant }) => {
      context.insert({ projection, operation, variant })
    }
  })

  return new GenerateContext({
    document: { type: 'oas', value: doc },
    settings: undefined,
    logger: mockLogger,
    captureCurrentResult: () => {},
    // The handler inserts the models of other generators. Each of them is in
    // the stack, because a generator's enrichments are read with the schema
    // of its entry.
    toGeneratorConfigMap: toStackOf(PEER_IDS, {}, [...PEER_ENTRIES, entry])
  })
}

Deno.test('projection options - each insertion carries its own options through name, file and value', () => {
  const context = buildContext(HandlerProjection)
  const { files } = context.toArtifacts(new StackTrail(['test']))

  const inputFile = files.get('@/models/PetInput.generated.ts')
  const outputFile = files.get('@/models/PetOutput.generated.ts')
  assertExists(inputFile)
  assertExists(outputFile)
  assertInstanceOf(inputFile, CodeFileBase)
  assertInstanceOf(outputFile, CodeFileBase)

  const input = inputFile.findDefinitions({ name: 'PetInput' })?.[0]
  const output = outputFile.findDefinitions({ name: 'PetOutput' })?.[0]
  assertExists(input)
  assertExists(output)
  assertInstanceOf(input.value, PetModel)
  assertInstanceOf(output.value, PetModel)
  assertEquals(input.value.options, { suffix: 'Input' })
  assertEquals(output.value.options, { suffix: 'Output' })
  assertEquals(String(input.value), "{ kind: 'Input' }")

  const handlerFile = files.get('@/handlers/handler.generated.ts')
  assertExists(handlerFile)
  assertInstanceOf(handlerFile, CodeFileBase)
  assertEquals(
    String(handlerFile.findDefinitions({ name: 'handler' })?.[0]?.value),
    '(PetInput) => PetOutput'
  )
})

Deno.test('projection options - a cache hit with the same options is reused; different options throw', () => {
  const context = buildContext(HandlerProjection)

  const first = context.insert({ projection: ForgetfulModel, ref: pet, options: { suffix: 'Input' } })
  const again = context.insert({ projection: ForgetfulModel, ref: pet, options: { suffix: 'Input' } })
  assertStrictEquals(again.definition, first.definition)

  assertThrows(
    () => context.insert({ projection: ForgetfulModel, ref: pet, options: { suffix: 'Output' } }),
    Error,
    'Registered definition mismatch'
  )
})

Deno.test('projection options - a cache hit takes the options keys in any order', () => {
  const context = buildContext(HandlerProjection)
  const noted: PetOptions & { note: string } = { suffix: 'Input', note: 'a' }
  const reordered: PetOptions & { note: string } = { note: 'a', suffix: 'Input' }

  const first = context.insert({ projection: ForgetfulModel, ref: pet, options: noted })
  const again = context.insert({ projection: ForgetfulModel, ref: pet, options: reordered })

  assertStrictEquals(again.definition, first.definition)
})

Deno.test('projection options - an undefined option differs from a missing one', () => {
  const context = buildContext(HandlerProjection)
  const noted: PetOptions & { note: undefined } = { suffix: 'Input', note: undefined }

  context.insert({ projection: ForgetfulModel, ref: pet, options: { suffix: 'Input' } })

  assertThrows(
    () => context.insert({ projection: ForgetfulModel, ref: pet, options: noted }),
    Error,
    'Registered definition mismatch'
  )
})

const operation = new OasOperation({
  ...fillers.OasOperation,
  path: '/pets',
  method: 'get',
  pathItem: nothing,
  responses: {}
})
const webhook = new OasWebhook({
  ...fillers.OasWebhook,
  name: 'newPet',
  method: 'post',
  pathItem: nothing,
  responses: {}
})

type Insert = (context: GenerateContext, options: PetOptions) => { definition: unknown }

const inserts: [kind: string, insert: Insert][] = [
  [
    'OAS operation',
    (context, options) =>
      context.insert({ projection: ForgetfulOperation, operation, options })
  ],
  [
    'webhook',
    (context, options) => context.insert({ projection: ForgetfulWebhook, webhook, options })
  ]
]

for (const [kind, insert] of inserts) {
  Deno.test(`projection options - ${kind}: a cache hit compares options by content`, () => {
    const context = buildContext(HandlerProjection)
    const noted: PetOptions & { note: string } = { suffix: 'Input', note: 'a' }
    const reordered: PetOptions & { note: string } = { note: 'a', suffix: 'Input' }

    const first = insert(context, noted)

    assertStrictEquals(insert(context, reordered).definition, first.definition)
    assertThrows(() => insert(context, { suffix: 'Input' }), Error, 'Cached options')
  })
}

Deno.test('projection options - only noExport, variant and options reach the engine from the trailing argument', () => {
  const context = buildContext(LeakyHandler)
  const { files } = context.toArtifacts(new StackTrail(['test']))

  assertEquals(files.has('@/somewhere/else.ts'), false)
  assertExists(files.get('@/models/Pet.generated.ts'))

  const handlerFile = files.get('@/handlers/leaky.generated.ts')
  assertInstanceOf(handlerFile, MockFile)
  assertEquals(handlerFile.imports.has('@/models/Pet.generated.ts'), true)

})

// Type-level: the call surface follows what the peer declares. Never run.
export const _typeChecks = (
  context: GenerateContextType,
  ref: RefParts,
  operation: OasOperation,
  handler: HandlerProjection
) => {
  context.insert({ projection: PetModel, ref, options: { suffix: 'Input' } })
  context.insert({ projection: PetModel, ref, options: { suffix: 'Input' }, noExport: true })
  // @ts-expect-error options are required when the peer declares them
  context.insert({ projection: PetModel, ref })
  // @ts-expect-error options are required when the peer declares them
  context.insert({ projection: PetModel, ref, noExport: true })
  // @ts-expect-error options must match the declared shape
  context.insert({ projection: PetModel, ref, options: { suffix: 1 } })

  context.insert({ projection: PlainModel, ref })
  context.insert({ projection: PlainModel, ref, noExport: true })
  // @ts-expect-error a peer without options refuses stray ones
  context.insert({ projection: PlainModel, ref, options: { suffix: 'Input' } })

  context.insert({ projection: MaybeModel, ref })
  context.insert({ projection: MaybeModel, ref, options: { suffix: 'Input' } })

  context.insert({ projection: HandlerProjection, operation })
  // @ts-expect-error a peer without options refuses stray ones
  context.insert({ projection: HandlerProjection, operation, options: { suffix: 'Input' } })

  handler.insert({ projection: PetModel, ref, options: { suffix: 'Input' } })
  // @ts-expect-error options are required when the peer declares them
  handler.insert({ projection: PetModel, ref })
  handler.insert({ projection: PlainModel, ref })

  context.toModelContentSettings({ ref, projection: PlainModel, variant: 'main' })
  context.toModelContentSettings({
    ref,
    projection: PetModel,
    variant: 'main',
    options: { suffix: 'Input' }
  })
  // @ts-expect-error options are required when the peer declares them
  context.toModelContentSettings({ ref, projection: PetModel, variant: 'main' })
}
