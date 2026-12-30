/**
 * A run that fails outside the per-item catches gives one `RUN_FAILED`
 * issue. Its `location` names the entry and the phase that threw, its
 * `cause` keeps the stack, and its `protocol` is the input's.
 */
import { assertEquals } from '@std/assert'
import { stub } from '@std/testing/mock'
import type { OpenAPIV3 } from 'openapi-types'
import * as v from 'valibot'
import { CoreContext } from '@/context/CoreContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import type { ParseIssue } from '@/context/ParseIssue.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile } from '@/test/MockFile.ts'
import { emptyEnrichmentSchema, type Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ClientSettings } from '@/types/Settings.ts'
import type { SkmtcDocumentInput } from '@/types/SkmtcDocument.ts'

const ok = { responses: { '200': { description: 'ok' } } }

const oasDocument: OpenAPIV3.Document = {
  openapi: '3.0.0',
  info: { title: 'T', version: '1' },
  paths: { '/pets': { get: ok } },
  components: { schemas: { User: { type: 'string' } } }
}

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new MockDefinition({ context, identifier, value }),
  toImport: () => {
    throw new Error('this test registers no cross-file imports')
  },
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

const ModelBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'models',
  toIdentifierName: ({ ref }) => ref.refName,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/models.txt')
})

/** Renders by throwing, so the run fails in Render. */
class UnrenderableModel extends ModelBase {
  override toString(): string {
    throw new Error('cannot render User')
  }
}

const renderFailingGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
  models: toModelEntry({
    id: 'models',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform: ({ context, ref }) => {
      context.insert({ projection: UnrenderableModel, ref })
    }
  })
})

const operationGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // @ts-expect-error see above
  ops: toOasOperationEntry({ id: 'ops', transform: () => {} })
})

// `toVariantList` throws outside the per-variant `try` when the
// enrichments of an operation have no `main` variant.
const noMainSettings: ClientSettings = {
  enrichments: { ops: { '/pets': { get: { admin: {} } } } }
}

type RunArgs = {
  document: SkmtcDocumentInput
  settings?: ClientSettings
  toGeneratorConfigMap?: <E = undefined>() => GeneratorsMapContainer<E>
}

const runToArtifacts = ({
  document,
  settings,
  toGeneratorConfigMap = operationGenerators
}: RunArgs) => {
  const consoleStubs = [stub(console, 'log'), stub(console, 'error')]

  try {
    return new CoreContext({ spanId: 's', silent: true }).toArtifacts({
      document,
      settings,
      toGeneratorConfigMap,
      stackTrail: new StackTrail(['TEST']),
      silent: true
    }).parseIssues
  } finally {
    consoleStubs.forEach(consoleStub => consoleStub.restore())
  }
}

const runFailedIssues = (issues: ParseIssue[]) => issues.filter(({ type }) => type === 'RUN_FAILED')

const assertRunFailed = (
  issues: ParseIssue[],
  expected: { protocol: 'oas'; location: string; message: string }
) => {
  const failed = runFailedIssues(issues)

  assertEquals(failed.length, 1)
  const [issue] = failed

  if (issue.level !== 'error') {
    throw new Error('expected an error issue')
  }
  assertEquals(issue.protocol, expected.protocol)
  assertEquals(issue.location, expected.location)
  assertEquals(issue.message, expected.message)
  assertEquals(issue.cause?.stack?.includes(issue.cause.message), true)
}

Deno.test('toArtifacts - a throw in Render names the render phase', () => {
  assertRunFailed(
    runToArtifacts({
      document: { type: 'oas', value: oasDocument },
      toGeneratorConfigMap: renderFailingGenerators
    }),
    {
      protocol: 'oas',
      location: 'toArtifacts:render',
      message: 'render phase failed: cannot render User'
    }
  )
})

Deno.test('toArtifacts - a throw in Render keeps the parse issues recorded before it', () => {
  const issues = runToArtifacts({
    document: {
      type: 'oas',
      value: {
        ...oasDocument,
        components: {
          schemas: {
            User: { type: 'string' },
            // `minLength` must be a number: one INVALID_SCHEMA error in Parse.
            Bad: { type: 'string', minLength: 'oops' } as unknown as OpenAPIV3.SchemaObject
          }
        }
      }
    },
    toGeneratorConfigMap: renderFailingGenerators
  })

  assertEquals(
    issues.map(({ type, location }) => [type, location]),
    [
      ['INVALID_SCHEMA', 'TEST:parse:components:schemas:Bad'],
      ['RUN_FAILED', 'toArtifacts:render']
    ]
  )
})

Deno.test('toArtifacts - a throw in Parse names the parse phase', () => {
  assertRunFailed(
    runToArtifacts({ document: { type: 'oas', value: { ...oasDocument, openapi: '4.0.0' } } }),
    {
      protocol: 'oas',
      location: 'toArtifacts:parse',
      message:
        'parse phase failed: Unsupported OpenAPI version: 4.0.0 — expected 3.0.x, 3.1.x or 3.2.x'
    }
  )
})

Deno.test('toArtifacts - a throw in Generate outside the per-item catches names generate', () => {
  const [issue] = runFailedIssues(
    runToArtifacts({ document: { type: 'oas', value: oasDocument }, settings: noMainSettings })
  )

  assertEquals(issue.location, 'toArtifacts:generate')
  assertEquals(issue.message.startsWith('generate phase failed: '), true)
})

const throwingOperationGenerators = <E = undefined>(): GeneratorsMapContainer<E> => ({
  // @ts-expect-error see above
  ops: toOasOperationEntry({
    id: 'ops',
    transform: () => {
      throw new Error('cannot generate')
    }
  })
})

// A typo'd generator id: one UNKNOWN_GENERATOR_ID warning from the audit.
const typoSettings: ClientSettings = { enrichments: { opz: { '/pets': { get: { main: {} } } } } }

const toEnrichmentWarningTypes = (toGeneratorConfigMap: RunArgs['toGeneratorConfigMap']) => {
  const consoleStubs = [stub(console, 'log'), stub(console, 'error')]

  try {
    const { parseIssues, enrichmentWarnings } = new CoreContext({
      spanId: 's',
      silent: true
    }).toArtifacts({
      document: { type: 'oas', value: oasDocument },
      settings: typoSettings,
      toGeneratorConfigMap: toGeneratorConfigMap ?? operationGenerators,
      stackTrail: new StackTrail(['TEST']),
      silent: true
    })

    return {
      failed: runFailedIssues(parseIssues).map(({ location }) => location),
      warnings: enrichmentWarnings.map(({ type }) => type)
    }
  } finally {
    consoleStubs.forEach(consoleStub => consoleStub.restore())
  }
}

Deno.test('toArtifacts - a failed subject keeps the enrichment warnings', () => {
  assertEquals(toEnrichmentWarningTypes(throwingOperationGenerators), {
    failed: ['toArtifacts:generate'],
    warnings: ['UNKNOWN_GENERATOR_ID']
  })
})

Deno.test('toArtifacts - a throw in Render keeps the enrichment warnings', () => {
  assertEquals(toEnrichmentWarningTypes(renderFailingGenerators), {
    failed: ['toArtifacts:render'],
    warnings: ['UNKNOWN_GENERATOR_ID']
  })
})

Deno.test('toSupportedSubjects and toEnrichmentDefaults - the failure names the entry and phase', () => {
  const context = new CoreContext({ spanId: 's', silent: true })
  const args = {
    document: { type: 'oas' as const, value: oasDocument },
    settings: undefined,
    // Read during Generate, outside any per-item catch.
    toGeneratorConfigMap: <E = undefined>(): GeneratorsMapContainer<E> => {
      throw new Error('no generators')
    },
    stackTrail: new StackTrail(['TEST'])
  }
  const consoleStub = stub(console, 'error')

  try {
    const subjectIssues = context.toSupportedSubjects(args).parseIssues
    const defaultsIssues = context.toEnrichmentDefaults(args).parseIssues
    const parseIssues = context.toSupportedSubjects({
      ...args,
      document: { type: 'oas', value: { ...oasDocument, openapi: '4.0.0' } }
    }).parseIssues

    assertEquals(
      [subjectIssues, defaultsIssues, parseIssues].map(issues =>
        runFailedIssues(issues).map(({ location }) => location)
      ),
      [
        ['toSupportedSubjects:generate'],
        ['toEnrichmentDefaults:generate'],
        ['toSupportedSubjects:parse']
      ]
    )
  } finally {
    consoleStub.restore()
  }
})

Deno.test('toSupportedSubjects and toEnrichmentDefaults - write and close the log file', () => {
  const logsPath = Deno.makeTempDirSync()
  const args = {
    document: { type: 'oas' as const, value: { ...oasDocument, openapi: '4.0.0' } },
    settings: undefined,
    toGeneratorConfigMap: operationGenerators,
    stackTrail: new StackTrail(['TEST'])
  }
  const consoleStub = stub(console, 'error')

  try {
    new CoreContext({ spanId: 'subjects', logsPath, silent: true }).toSupportedSubjects(args)
    new CoreContext({ spanId: 'defaults', logsPath, silent: true }).toEnrichmentDefaults(args)

    for (const spanId of ['subjects', 'defaults']) {
      const written = Deno.readTextFileSync(`${logsPath}/${spanId}.txt`)
      assertEquals(written.includes('Unsupported OpenAPI version: 4.0.0'), true)
    }
  } finally {
    consoleStub.restore()
    Deno.removeSync(logsPath, { recursive: true })
  }
})

Deno.test('toSupportedSubjects - an `isSupported` that reads enrichments which do not match is named in the location, as data', () => {
  const reader = toOasOperationEntry({
    id: '@acme/gen-reader',
    toEnrichmentSchema: () =>
      v.object({
        subject: v.undefined(),
        generator: v.object({ methods: v.array(v.string()) }),
        stack: v.undefined()
      }),
    isSupported: ({ context, operation }): boolean =>
      reader
        .toEnrichments?.({ context, operation, variant: 'main' })
        .generator.methods.includes(operation.method) ?? false,
    transform: () => {}
  })

  const { parseIssues } = new CoreContext({ spanId: 's', silent: true }).toSupportedSubjects({
    document: { type: 'oas', value: oasDocument },
    settings: undefined,
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
    toGeneratorConfigMap: () => ({ [reader.id]: reader }),
    stackTrail: new StackTrail(['TEST'])
  })

  // The message tells the user to fix the config. A host that did not send the
  // enrichments must not repeat it, so it needs the error and the generator as data.
  assertEquals(
    runFailedIssues(parseIssues).map(({ location, ...issue }) => ({
      location,
      name: 'cause' in issue ? issue.cause?.name : undefined
    })),
    [{ location: 'toSupportedSubjects:generate:@acme/gen-reader', name: 'EnrichmentMismatchError' }]
  )
})

Deno.test('toEnrichmentDefaults - a hook that throws is one issue that names its generator', () => {
  const failing = toOasOperationEntry({
    id: '@acme/gen-failing',
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    toEnrichmentDefaults: () => {
      throw new Error('boom in defaults')
    },
    transform: () => {}
  })

  // The hook throws two times, and gives one issue.
  const twoOperations: OpenAPIV3.Document = {
    ...oasDocument,
    paths: { '/pets': { get: ok, post: ok } }
  }

  const { enrichmentDefaults, parseIssues } = new CoreContext({
    spanId: 's',
    silent: true
  }).toEnrichmentDefaults({
    document: { type: 'oas', value: twoOperations },
    settings: undefined,
    // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field (NEXT #5)
    toGeneratorConfigMap: () => ({ [failing.id]: failing }),
    stackTrail: new StackTrail(['TEST'])
  })

  assertEquals(enrichmentDefaults, {})
  assertEquals(
    runFailedIssues(parseIssues).map(({ location, message }) => ({ location, message })),
    [
      {
        location: 'toEnrichmentDefaults:generate:@acme/gen-failing',
        message: '@acme/gen-failing could not give its enrichment defaults: boom in defaults'
      }
    ]
  )
})
