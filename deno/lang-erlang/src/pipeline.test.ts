/**
 * The language seam through the real engine (`toArtifacts`): a model that
 * is a module and refers to another module, and a file of single types
 * and functions, which the file exports.
 */
import { nothing, Present } from '@skmtc/core/Nothing'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { toModelRef } from '@skmtc/core/ModelDriver'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { GeneratorEntry, GeneratorsMapContainer } from '@skmtc/core/GeneratorType'
import { emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { assertEquals, assertStringIncludes } from '@std/assert'
import { ErlangDoc } from '@/src/ErlangDoc.ts'
import { ErlangFunction, ErlangParameter } from '@/src/ErlangFunction.ts'
import { ErlangName } from '@/src/ErlangName.ts'
import { createFunction, createType } from '@/src/createIdentifier.ts'
import { defineAndRegister } from '@/src/register.ts'
import { toErlangModelProjectionBase } from '@/src/toErlangModelProjectionBase.ts'

const ID = '@test/gen-erlang'

const document = {
  openapi: '3.0.3',
  info: { title: 'Test', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Pet: {
        type: 'object',
        description: 'A pet.',
        properties: { owner: { $ref: '#/components/schemas/Owner' } },
      },
      Owner: { type: 'object', properties: { name: { type: 'string' } } },
    },
  },
}

const ModelBase = toErlangModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new ErlangName(ref.refName).toAtom(),
  toIdentifierType: () => ({ type: 'module' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/${new ErlangName(ref.refName).toAtom()}.erl`),
})

/**
 * A model that is a module: its documentation, and the type `t` that it
 * registers in its file, with the module of each property.
 */
class TestModel extends ModelBase {
  doc: ErlangDoc
  propertyModules: string[]

  constructor(
    { context, ref, settings, destinationPath }: ModelProjectionConstructorArgs<EmptyEnrichments>,
  ) {
    super({ context, ref, settings })

    const schema = context.resolveSchemaRefOnce(ref)

    this.doc = new ErlangDoc({
      text: 'description' in schema ? schema.description : nothing,
      attribute: 'moduledoc',
    })

    const properties = 'properties' in schema ? Object.values(schema.properties) : []

    this.propertyModules = properties
      .filter((property) => property.type === 'ref')
      .map((ref) => {
        return toModelRef({ context, ref, destinationPath, projection: TestModel, variant: 'main' })
          .settings.identifier.name
      })

    defineAndRegister(context, {
      identifier: createType('t'),
      value: `{${this.propertyModules}}`,
      description: new Present('The model.'),
      destinationPath: settings.exportPath,
    })

    // A type and two functions beside the model, in a file of their own.
    // The module does not export the second function.
    defineAndRegister(context, {
      identifier: createType(`${settings.identifier.name}_id`),
      value: 'binary()',
      description: new Present('An id.'),
      destinationPath: normalizeWorkspacePath('@/ids.erl'),
    })

    defineAndRegister(context, {
      identifier: createFunction(`${settings.identifier.name}_id`, { arity: 1 }),
      value: `${settings.identifier.name}_id(Id) ->\n    Id.`,
      description: nothing,
      destinationPath: normalizeWorkspacePath('@/ids.erl'),
    })

    const check = new ErlangFunction({
      name: `check_${settings.identifier.name}_id`,
      description: nothing,
      parameters: [new ErlangParameter({ name: 'Id', type: 'binary()' })],
      result: 'boolean()',
      expressions: ['is_binary(Id)'],
      exported: false,
    })

    defineAndRegister(context, {
      identifier: check.identifier,
      value: check,
      description: nothing,
      destinationPath: normalizeWorkspacePath('@/ids.erl'),
    })
  }

  override toString(): string {
    return `${this.doc}`
  }
}

type RunSettings = { generatedSuffix?: string }

const run = (settings: RunSettings = { generatedSuffix: '' }) => {
  const entry = toModelEntry<EmptyEnrichments>({
    id: ID,
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: ({ context, ref }) => {
      context.insert({ projection: TestModel, ref })
    },
  })

  // One test stack serves every enrichment type the run asks for, so the
  // type is a claim here.
  const stack: Record<string, GeneratorEntry<unknown>> = { [ID]: entry }

  const toGeneratorConfigMap = <EnrichmentType = undefined>() =>
    stack as GeneratorsMapContainer<EnrichmentType>

  return toArtifacts({
    traceId: 'erlang-test',
    spanId: 'erlang-test',
    // The document is a plain literal: the OpenAPI document type is a claim here.
    document: { type: 'oas', value: document as never },
    settings: { basePath: './petstore/src', ...settings },
    stackTrail: new StackTrail(['erlang', 'test']),
    toGeneratorConfigMap,
    startAt: Date.now(),
    silent: true,
  })
}

Deno.test('the file of a model is its module: documentation, exports, then the type', () => {
  const { artifacts, manifest } = run()

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)

  assertEquals(Object.keys(artifacts).toSorted(), [
    'petstore/src/ids.erl',
    'petstore/src/owner.erl',
    'petstore/src/pet.erl',
  ])

  assertEquals(
    artifacts['petstore/src/pet.erl'],
    `%% Code generated by Skmtc. DO NOT EDIT.
-module(pet).
-moduledoc "A pet.".

-export_type([t/0]).

-doc "The model.".
-type t() :: {owner}.
`,
  )
})

Deno.test('a file writes its exports, then each type, then each function', () => {
  const { artifacts } = run()

  // `Owner` is built first: `Pet` refers to it before it registers its own id.

  assertEquals(
    artifacts['petstore/src/ids.erl'],
    `%% Code generated by Skmtc. DO NOT EDIT.
-module(ids).

-export([
    owner_id/1,
    pet_id/1
]).
-export_type([
    owner_id/0,
    pet_id/0
]).

-doc "An id.".
-type owner_id() :: binary().

-doc "An id.".
-type pet_id() :: binary().

owner_id(Id) ->
    Id.

-spec check_owner_id(Id) ->
    boolean()
when
    Id :: binary().
check_owner_id(Id) ->
    is_binary(Id).

pet_id(Id) ->
    Id.

-spec check_pet_id(Id) ->
    boolean()
when
    Id :: binary().
check_pet_id(Id) ->
    is_binary(Id).
`,
  )
})

Deno.test('the default suffix of generated files stops the run, and the message says what to set', () => {
  const { artifacts, manifest } = run({})

  assertEquals(artifacts, {})
  assertStringIncludes(JSON.stringify(manifest.parseIssues), 'set settings.generatedSuffix to')
})
