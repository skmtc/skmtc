/**
 * The enrichment schema of a generator is on its entry, and only there.
 *
 * A projection base has no schema. Its `toEnrichments` asks the run for the
 * schema of its generator's entry, by the generator's id. So a generator
 * whose projection is inserted must be in the stack, and its projections are
 * parsed with the schema that its entry states.
 *
 * Uses neutral doubles only (MockFile / MockDefinition / MockImport /
 * IdentifierBase) — core tests stay language-agnostic.
 */

import { assertEquals, assertInstanceOf, assertStringIncludes, assertThrows } from '@std/assert'
import * as log from '@std/log'
import * as v from 'valibot'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { CodeFileBase } from '@/dsl/CodeFileBase.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { EmptyEnrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { RefName } from '@/types/RefName.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'

// An unconfigured named logger has no handlers, so it is silent.
const mockLogger: log.Logger = log.getLogger('enrichment-schema-test-silent')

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

const MODELS_ID = '@test/models'
const HANDLERS_ID = '@test/handlers'

const pet = toSchemaComponentRef('Pet' as RefName)

/** What the model generator's entry accepts: a `prefix` in its generator scope. */
type ModelEnrichments = {
  subject: undefined
  generator: { prefix: string }
  stack: undefined
}

const modelEnrichmentSchema: v.GenericSchema<ModelEnrichments> = v.object({
  subject: v.undefined(),
  generator: v.object({ prefix: v.string() }),
  stack: v.undefined()
})

// The base states the TYPE of the enrichments. It has no schema: the name
// below is right only when the run parsed with the schema of the entry.
class PetModel extends toModelProjectionBase<ModelEnrichments>(NeutralSnippet, {
  id: MODELS_ID,
  toIdentifierName: ({ ref, enrichments }) => `${enrichments.generator.prefix}${ref.refName}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref }) => `@/models/${ref.refName}.ts`
}) {
  override toString() {
    return '{}'
  }
}

class Handler extends toOasOperationProjectionBase<EmptyEnrichments>(NeutralSnippet, {
  id: HANDLERS_ID,
  toIdentifierName: () => 'handler',
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: () => '@/handlers/handler.ts'
}) {
  model = this.insertModel(PetModel, pet)

  override toString() {
    return this.model.toName()
  }
}

const handlersEntry = toOasOperationEntry({
  id: HANDLERS_ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform: ({ context, operation, variant }) => {
    context.insertOperation({ projection: Handler, operation, variant })
  }
})

// In the stack for its schema. It takes no model itself, so each model in a
// file is one that the handler inserted.
const modelsEntry = toModelEntry({
  id: MODELS_ID,
  toEnrichmentSchema: () => modelEnrichmentSchema,
  isSupported: () => false,
  transform: () => {}
})

type BuildContextArgs = {
  // deno-lint-ignore no-explicit-any
  stack: Record<string, any>
  settings: ClientSettings | undefined
}

const buildContext = ({ stack, settings }: BuildContextArgs) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ title: 'Test', version: '1.0.0' }),
        operations: [
          new OasOperation({ path: '/pets', method: 'post', pathItem: undefined, responses: {} })
        ]
      })
    },
    settings,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: () => stack
  })

Deno.test('enrichment schema - an inserted model is parsed with the schema of its generator\'s entry', () => {
  const context = buildContext({
    stack: { [HANDLERS_ID]: handlersEntry, [MODELS_ID]: modelsEntry },
    settings: {
      basePath: './out',
      enrichments: { [MODELS_ID]: { _generator: { prefix: 'Api' } } }
    }
  })

  const { files } = context.toArtifacts(new StackTrail(['test']))

  const file = files.get('@/models/Pet.generated.ts')
  assertInstanceOf(file, CodeFileBase)

  // The name comes from `enrichments.generator.prefix`, which only the
  // entry's schema lets through.
  assertEquals(file.findDefinitions({ name: 'ApiPet' })?.length, 1)
})

Deno.test('enrichment schema - a value that the entry\'s schema refuses fails the insert, and names its place', () => {
  const context = buildContext({
    stack: { [HANDLERS_ID]: handlersEntry, [MODELS_ID]: modelsEntry },
    settings: {
      basePath: './out',
      enrichments: { [MODELS_ID]: { _generator: { prefix: 7 } } }
    }
  })

  const error = assertThrows(() => context.toArtifacts(new StackTrail(['test'])), Error)

  assertStringIncludes(error.message, MODELS_ID)
  assertStringIncludes(error.message, 'prefix')
})

Deno.test('enrichment schema - an insert of a generator that is not in the stack fails, and names the generator', () => {
  const context = buildContext({
    stack: { [HANDLERS_ID]: handlersEntry },
    settings: undefined
  })

  const error = assertThrows(() => context.toArtifacts(new StackTrail(['test'])), Error)

  assertStringIncludes(error.message, `Generator '${MODELS_ID}' is not in the stack`)
  assertStringIncludes(error.message, `Add '${MODELS_ID}' to the stack`)
})
