/**
 * The enrichment schema of a generator is on its entry, and only there.
 *
 * A projection base has no schema. Core finds the entry with the id of the
 * projection's generator, and parses with its schema. So a generator whose
 * projection is inserted must be in the stack, and its projections are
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
import { OasComponents } from '@/oas/components/Components.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasOperation } from '@/oas/operation/Operation.ts'
import { OasString } from '@/oas/string/String.ts'
import { CodeFileBase } from '@/dsl/CodeFileBase.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { EmptyEnrichments } from '@/types/Enrichments.ts'
import type { GeneratorEntry, GeneratorsMapContainer } from '@/types/GeneratorType.ts'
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
const ModelBase = toModelProjectionBase<ModelEnrichments>(NeutralSnippet, {
  id: MODELS_ID,
  toIdentifierName: ({ ref, enrichments }) => `${enrichments.generator.prefix}${ref.refName}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref }) => `@/models/${ref.refName}.ts`
})

class Model extends ModelBase {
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
  model = this.insertModel(Model, pet)

  override toString() {
    return this.model.toName()
  }
}

// It says what it inserts, so a run can name each missing generator before it starts.
const handlersEntry = toOasOperationEntry({
  id: HANDLERS_ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Handler, Model],
  transform: ({ context, operation, variant }) => {
    context.insertOperation({ projection: Handler, operation, variant })
  }
})

// The same generator with no `projections`: a run learns what it inserts
// only when it inserts.
const silentHandlersEntry = toOasOperationEntry({
  id: HANDLERS_ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform: ({ context, operation, variant }) => {
    context.insertOperation({ projection: Handler, operation, variant })
  }
})

// It takes each model of the document: `Pet` and `Tag`.
const modelsEntry = toModelEntry({
  id: MODELS_ID,
  toEnrichmentSchema: () => modelEnrichmentSchema,
  transform: ({ context, ref }) => {
    context.insertModel(Model, ref)
  }
})

const prefixSettings: ClientSettings = {
  basePath: './out',
  enrichments: { [MODELS_ID]: { _generator: { prefix: 'Api' } } }
}

type ToConfigMap = <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>

const buildContext = (toGeneratorConfigMap: ToConfigMap, settings: ClientSettings | undefined) =>
  new GenerateContext({
    document: {
      type: 'oas',
      value: new OasDocument({
        openapi: '3.0.0',
        info: new OasInfo({ title: 'Test', version: '1.0.0' }),
        operations: [
          new OasOperation({ path: '/pets', method: 'post', pathItem: undefined, responses: {} })
        ],
        components: new OasComponents({
          schemas: Object.fromEntries(['Pet', 'Tag'].map(name => [name, new OasString({})]))
        })
      })
    },
    settings,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap
  })

/** The names of the definitions in one generated file, or none when the file is absent. */
const toDefinitionNames = (context: GenerateContext, path: string, name: string): number => {
  const { files } = context.toArtifacts(new StackTrail(['test']))
  const file = files.get(path)

  if (file === undefined) {
    return 0
  }

  assertInstanceOf(file, CodeFileBase)

  return file.findDefinitions({ name })?.length ?? 0
}

Deno.test("enrichment schema - an inserted model is parsed with the schema of its generator's entry", () => {
  const context = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), prefixSettings)

  // The name comes from `enrichments.generator.prefix`, which only the
  // entry's schema lets through.
  assertEquals(toDefinitionNames(context, '@/models/Pet.generated.ts', 'ApiPet'), 1)
})

Deno.test("enrichment schema - a value that the entry's schema refuses fails the insert, and names its place", () => {
  const context = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), {
    basePath: './out',
    enrichments: { [MODELS_ID]: { _generator: { prefix: 7 } } }
  })

  const error = assertThrows(() => context.toArtifacts(new StackTrail(['test'])), Error)

  assertStringIncludes(error.message, MODELS_ID)
  assertStringIncludes(error.message, 'prefix')
})

Deno.test('enrichment schema - the entry is found by its id, whatever key the host gives it', () => {
  // A host can key its map by any name. A lookup by that key would find no
  // entry here, or the entry of another generator.
  const stack: Record<string, GeneratorEntry<unknown>> = {
    handlers: handlersEntry,
    models: modelsEntry
  }
  // The run asks for the map once for each enrichment type its caller names.
  const toNamedStack: ToConfigMap = <EnrichmentType = undefined>() =>
    stack as GeneratorsMapContainer<EnrichmentType>

  const context = buildContext(toNamedStack, prefixSettings)

  assertEquals(toDefinitionNames(context, '@/models/Pet.generated.ts', 'ApiPet'), 1)
})

Deno.test('enrichment schema - a generator that settings.skip names whole keeps its entry, and generates only what is inserted', () => {
  // The way to have a peer in the stack and not have it take every subject.
  const settings: ClientSettings = { ...prefixSettings, skip: [MODELS_ID] }

  const pets = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), settings)
  const tags = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), settings)

  // The handler inserts `Pet`. No generator inserts `Tag`.
  assertEquals(toDefinitionNames(pets, '@/models/Pet.generated.ts', 'ApiPet'), 1)
  assertEquals(toDefinitionNames(tags, '@/models/Tag.generated.ts', 'ApiTag'), 0)

  // With no skip, the model generator takes `Tag` too.
  const unskipped = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), prefixSettings)
  assertEquals(toDefinitionNames(unskipped, '@/models/Tag.generated.ts', 'ApiTag'), 1)
})

// The trap: the audit stops at a skipped generator, so it once said "its
// enrichments were not applied" for every one of them. The handler's insert
// of `Pet` uses the prefix, so for this run that line was false.
Deno.test('enrichment schema - for a skipped generator the info line says if an insert used its enrichments', () => {
  const settings: ClientSettings = { ...prefixSettings, skip: [MODELS_ID] }

  const inserted = buildContext(toStackOf([], {}, [handlersEntry, modelsEntry]), settings)
  const [insertedLine, ...otherLines] = inserted.toArtifacts(new StackTrail(['test'])).enrichmentWarnings

  assertEquals(otherLines, [])
  assertEquals(insertedLine.type, 'SKIPPED_GENERATOR_ENRICHMENT')
  assertEquals(insertedLine.level, 'info')
  assertStringIncludes(insertedLine.message, 'apply only to the definitions that other generators insert')

  // No generator inserts a model here, so nothing read the prefix.
  const alone = buildContext(toStackOf([], {}, [modelsEntry]), settings)
  const [aloneLine] = alone.toArtifacts(new StackTrail(['test'])).enrichmentWarnings

  assertEquals(aloneLine.type, 'SKIPPED_GENERATOR_ENRICHMENT')
  assertStringIncludes(aloneLine.message, 'its enrichments were not applied')
})

Deno.test('enrichment schema - a run names each generator that an entry declares and the stack lacks, before it starts', () => {
  const context = buildContext(toStackOf([], {}, [handlersEntry]), undefined)

  const error = assertThrows(() => context.toArtifacts(new StackTrail(['test'])), Error)

  assertStringIncludes(error.message, `'${MODELS_ID}' (inserted by '${HANDLERS_ID}')`)
  assertStringIncludes(error.message, 'Add each one to the stack')
  assertStringIncludes(error.message, 'settings.skip')
})

Deno.test('enrichment schema - an insert with no entry for its generator fails, and says which ids the stack has', () => {
  // This entry declares no projections, so the run learns of the insert
  // when it happens.
  const context = buildContext(toStackOf([], {}, [silentHandlersEntry]), undefined)

  const error = assertThrows(() => context.toArtifacts(new StackTrail(['test'])), Error)

  assertStringIncludes(error.message, `No entry in the stack has the id '${MODELS_ID}'`)
  // Both causes: the generator is missing, or a base and its entry differ in id.
  assertStringIncludes(error.message, 'add it')
  assertStringIncludes(error.message, 'state different ids')
  assertStringIncludes(error.message, `In the stack: ${HANDLERS_ID}`)
})
