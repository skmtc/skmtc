/**
 * A counted module in the real pipeline: two models that ask for one
 * module name. Each module gets a file of its own name when the
 * generator builds the path from `name`.
 *
 * The Erlang `Lang` does not set `oneDeclarationPerFile`: the functions of
 * an operation module share one file.
 */
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import { emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { EmptyEnrichments } from '@skmtc/core/Enrichments'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { assertEquals } from '@std/assert'
import { ErlangName } from '@/src/ErlangName.ts'
import { erlang } from '@/src/ErlangLang.ts'
import { toErlangModelProjectionBase } from '@/src/toErlangModelProjectionBase.ts'

const ID = '@test/gen-erlang-one-declaration'

const ModelBase = toErlangModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => `${new ErlangName(ref.refName).toAtom()}_model`,
  toIdentifierType: () => ({ type: 'module' }),
  // The path is built from `name`, the name that the run gave the model.
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/${name}.erl`),
})

class Model extends ModelBase {
  constructor({ context, ref, settings }: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super({ context, ref, settings })
  }

  override toString(): string {
    return ''
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Model],
  transform({ context, ref }) {
    context.insert({ projection: Model, ref })
  },
})

const run = (schemas: Record<string, unknown>) =>
  toArtifacts({
    traceId: 'erlang-test',
    spanId: 'erlang-test',
    // The document is a plain literal: the OpenAPI document type is a claim here.
    document: {
      type: 'oas',
      value: {
        openapi: '3.0.3',
        info: { title: 'Test', version: '1.0.0' },
        paths: {},
        components: { schemas },
      } as never,
    },
    settings: { basePath: './petstore/src', generatedSuffix: '' },
    stackTrail: new StackTrail(['erlang', 'test']),
    // The cast bridges the config map's caller-chosen EnrichmentType generic.
    toGeneratorConfigMap: (() => ({ [entry.id]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true,
  })

const object = { type: 'object', properties: { id: { type: 'string' } } }

Deno.test('the Erlang Lang does not state one declaration for each file: functions share a module', () => {
  assertEquals(erlang.oneDeclarationPerFile, undefined)
})

Deno.test('two models that ask for one module name get a file each, with the name of its module', () => {
  const { artifacts, manifest } = run({ JobStatus: object, job_status: object })

  assertEquals(JSON.stringify(manifest.results).includes('error'), false)
  assertEquals(Object.keys(artifacts).toSorted(), [
    'petstore/src/job_status_model.erl',
    'petstore/src/job_status_model2.erl',
  ])
  assertEquals(
    artifacts['petstore/src/job_status_model2.erl'].includes('-module(job_status_model2).'),
    true,
  )
})
