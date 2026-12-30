/**
 * `toArtifactsSteps` is the run of `toArtifacts` with `onArtifact`, in steps
 * that the caller asks for.
 *
 * Neutral doubles only (MockFile, MockDefinition): core tests stay
 * language-agnostic.
 */
import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { stub } from '@std/testing/mock'
import { toArtifacts, type TransformArgs } from '@/run/toArtifacts.ts'
import { toArtifactsSteps } from '@/run/toArtifactsSteps.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toModelEntry } from '@/dsl/model/toModelEntry.ts'
import { toOasOperationProjectionBase } from '@/dsl/operation/oas/toOasOperationProjectionBase.ts'
import { toOasOperationEntry } from '@/dsl/operation/oas/toOasOperationEntry.ts'
import { toWebhookProjectionBase } from '@/dsl/webhook/toWebhookProjectionBase.ts'
import { toWebhookEntry } from '@/dsl/webhook/toWebhookEntry.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { OasOperationProjectionConstructorArgs } from '@/dsl/operation/oas/types.ts'
import type { GeneratorsMapContainer } from '@/types/GeneratorType.ts'
import type { ArtifactStep } from '@/context/generateTypes.ts'
import { oxcAdapter } from '@/anchors/oxcAdapter.ts'
import { toDocument, toTransformArgs } from '@/test/dumpRun.ts'
import type { RunArgs } from '@/test/dumpRun.ts'
import { toReleaseDocuments } from '@/test/releaseDocuments.ts'

type StepsArgs = Omit<TransformArgs, 'onArtifact'>
type RunResult = ReturnType<typeof toArtifacts>

/** The files that a run gave, in order, and its result. */
type Outcome = { files: ArtifactStep[]; result: RunResult }

const toSteps = (args: StepsArgs): Outcome => {
  const files: ArtifactStep[] = []
  const steps = toArtifactsSteps(args)
  let step = steps.next()

  while (!step.done) {
    files.push(step.value)
    step = steps.next()
  }

  return { files, result: step.value }
}

const toCallbacks = (args: StepsArgs): Outcome => {
  const files: ArtifactStep[] = []
  const result = toArtifacts({
    ...args,
    onArtifact: (path, content) => files.push({ path, content })
  })

  return { files, result }
}

/** A result without the times of the run. */
const toTimeless = ({ manifest, logs, ...result }: RunResult) => ({
  ...result,
  manifest: { ...manifest, deploymentId: undefined, endAt: undefined },
  logs: logs.map(line => ({ ...line, time: undefined }))
})

const toSortedIssues = ({ manifest }: RunResult) =>
  manifest.parseIssues.map(issue => JSON.stringify(issue)).sort()

const toRunFailed = ({ manifest }: RunResult) =>
  manifest.parseIssues.filter(({ type }) => type === 'RUN_FAILED')

const assertSameOutcome = (actual: Outcome, expected: Outcome): void => {
  assertEquals(actual.files, expected.files)
  assertEquals(toSortedIssues(actual.result), toSortedIssues(expected.result))
  assertEquals(toTimeless(actual.result), toTimeless(expected.result))
}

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

// A second definition in the file of each model, and one file for every webhook.
const TwinBase = toModelProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'twins',
  toIdentifierName: ({ ref }) => `${ref.refName}Twin`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/models/${ref.refName}.txt`)
})

class Twin extends TwinBase {
  override toString(): string {
    return 'twin'
  }
}

const HookBase = toWebhookProjectionBase<Enrichments>(NeutralSnippet, {
  id: 'hooks',
  toIdentifierName: ({ webhook }) => `hook_${webhook.name}`,
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ toWorkspacePath }) => toWorkspacePath('@/hooks/all.txt')
})

class Hook extends HookBase {
  override toString(): string {
    return 'hook'
  }
}

/** The generators of `dumpRun.ts`, with files that operations share, that two model generators share and that webhooks share. */
const toSharedFilesArgs = (args: RunArgs): StepsArgs => {
  const base = toTransformArgs({ ...args, onResponsesExportPath: () => {} })

  return {
    ...base,
    toGeneratorConfigMap: <E = undefined>(): GeneratorsMapContainer<E> => ({
      ...base.toGeneratorConfigMap<E>(),
      // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
      twins: toModelEntry({
        id: 'twins',
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections: [Twin],
        transform: ({ context, ref }) => {
          context.insert({ projection: Twin, ref })
        }
      }),
      // @ts-expect-error see above
      hooks: toWebhookEntry({
        id: 'hooks',
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections: [Hook],
        transform: ({ context, webhook }) => {
          context.insert({ projection: Hook, webhook })
        }
      })
    })
  }
}

const openapis = ['3.0.3', '3.1.0', '3.2.0']

for (const openapi of openapis) {
  for (const { label, document, settings } of toReleaseDocuments(openapi)) {
    Deno.test(`toArtifactsSteps - ${openapi}, ${label}: the files, issues and manifest of a run with onArtifact`, () => {
      const args = toSharedFilesArgs({ document, settings })
      const steps = toSteps(args)

      assert(steps.files.length > 0)
      assertEquals(toRunFailed(steps.result), [])
      assertEquals(steps.result.artifacts, {})
      assertEquals(
        Object.keys(steps.result.manifest.files).sort(),
        steps.files.map(({ path }) => path).sort()
      )
      assertSameOutcome(steps, toCallbacks(args))
    })
  }
}

const names = ['Alpha', 'Beta', 'Gamma', 'Delta']

/** Models that name nothing, so each one is a file of its own that is complete after its subject. */
const modelsDocument = toDocument({
  openapi: '3.0.3',
  info: { title: 'Models', version: '1' },
  paths: {},
  components: { schemas: Object.fromEntries(names.map(name => [name, { type: 'object' }])) }
})

const modelFile = (name: string) => `models/${name}.generated.txt`

/** The arguments of a run of the four models, which adds `run <name>` to `events` for each. */
const toModelsArgs = (events: string[] = [], failing?: string): StepsArgs =>
  toTransformArgs({
    document: modelsDocument,
    onModel: ({ ref }) => {
      events.push(`run ${ref.refName}`)

      if (ref.refName === failing) {
        throw new Error(`${ref.refName} broke`)
      }
    }
  })

Deno.test('toArtifactsSteps - a caller that waits after each step gets the same output', async () => {
  const args = toModelsArgs()
  const files: ArtifactStep[] = []
  const steps = toArtifactsSteps(args)
  let step = steps.next()

  while (!step.done) {
    await new Promise(resolve => setTimeout(resolve, 1))
    files.push(step.value)
    step = steps.next()
  }

  assertEquals(files.length, names.length)
  assertSameOutcome({ files, result: step.value }, toCallbacks(args))
})

Deno.test('toArtifactsSteps - a file is given before the generator of the next model runs', () => {
  const events: string[] = []

  for (const { path } of toArtifactsSteps(toModelsArgs(events))) {
    events.push(`give ${path}`)
  }

  assertEquals(
    events,
    names.flatMap(name => [`run ${name}`, `give ${modelFile(name)}`])
  )
})

// Each operation asks for its name in the constructor and again when it
// renders. The run answers, by the path and the method: a run that asked
// another run would get the name of the other document's operation.
class FolderSnippet extends SnippetBase {
  // A name is one definition in a folder, so two operations with files of their own can claim one name.
  static lang: Lang = {
    ...neutralLang,
    toNameScope: ({ path }) => path.slice(0, path.lastIndexOf('/'))
  }

  override toString(): string {
    return ''
  }
}

const NamedBase = toOasOperationProjectionBase<Enrichments>(FolderSnippet, {
  id: 'named',
  toIdentifierName: ({ operation }) => operation.operationId.valueOr('none'),
  toIdentifierType: () => ({ type: 'entity' }),
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/named/${name}.txt`)
})

class Named extends NamedBase {
  whenBuilt: string

  constructor(args: OasOperationProjectionConstructorArgs<Enrichments>) {
    super(args)

    this.whenBuilt = this.toAskedName()
  }

  toAskedName(): string {
    return Named.toIdentifierName({
      operation: this.operation,
      variant: 'main',
      enrichments: this.settings.enrichments
    })
  }

  override toString(): string {
    return `built as ${this.whenBuilt}, rendered as ${this.toAskedName()}`
  }
}

/** Operations at `/a`, `/b` and `/c`. The last two claim one name, so the run gives one of them a counter. */
const toNamedArgs = (name: string, events: string[] = []): StepsArgs => {
  const toOperation = (operationId: string) => ({
    get: { operationId, responses: { '204': { description: 'ok' } } }
  })

  return {
    ...toTransformArgs({
      document: toDocument({
        openapi: '3.0.3',
        info: { title: name, version: '1' },
        paths: {
          '/a': toOperation(`${name}First`),
          '/b': toOperation(`${name}Same`),
          '/c': toOperation(`${name}Same`)
        }
      }),
      settings: { generate: { deduplicate: 'increment' } }
    }),
    toGeneratorConfigMap: <E = undefined>(): GeneratorsMapContainer<E> => ({
      // @ts-expect-error a concrete-E config can't satisfy toGeneratorConfigMap's generic <E>() field
      named: toOasOperationEntry({
        id: 'named',
        toEnrichmentSchema: () => emptyEnrichmentSchema,
        projections: [Named],
        transform: ({ context, operation }) => {
          events.push(`run ${operation.path}`)
          context.insert({ projection: Named, operation })
        }
      })
    })
  }
}

Deno.test('toArtifactsSteps - two runs that take turns each give the files they give alone', () => {
  const alone = [toSteps(toNamedArgs('red')), toSteps(toNamedArgs('blue'))]
  const runs = ['red', 'blue'].map(name => toArtifactsSteps(toNamedArgs(name)))
  const files: ArtifactStep[][] = [[], []]
  const results: (RunResult | undefined)[] = [undefined, undefined]

  while (results.includes(undefined)) {
    runs.forEach((run, index) => {
      if (results[index] === undefined) {
        const step = run.next()

        if (step.done) {
          results[index] = step.value
        } else {
          files[index].push(step.value)
        }
      }
    })
  }

  assertEquals(files, alone.map(outcome => outcome.files))

  // Each file has the name of its own run, with its counter, both times it was asked for.
  assertEquals(
    files.map(given => given.map(({ content }) => content.match(/built as .*/)?.[0])),
    ['red', 'blue'].map(name =>
      [`${name}First`, `${name}Same`, `${name}Same2`].map(given => `built as ${given}, rendered as ${given}`)
    )
  )
})

// The trap: the plan asks for the path of each file before any step, and the
// path has the name with its counter only when the run answers for it.
Deno.test('toArtifactsSteps - a file that a counter names is given when it is complete', () => {
  const events: string[] = []

  for (const { path } of toArtifactsSteps(toNamedArgs('red', events))) {
    events.push(`give ${path}`)
  }

  assertEquals(events, [
    'run /a',
    'give named/redFirst.generated.txt',
    'run /b',
    'give named/redSame.generated.txt',
    'run /c',
    'give named/redSame2.generated.txt'
  ])
})

/** Stops a run as a `break` out of a `for...of` loop does: with no value. */
const stop = (steps: Iterator<ArtifactStep, RunResult, void>) => steps.return?.()

/** Runs `fn` with a folder for a log file. Returns the text of the log and how many `unload` listeners `fn` left. */
const withLogFile = (fn: (logsPath: string) => void): { log: string; listeners: number } => {
  const logsPath = Deno.makeTempDirSync()
  const listeners = new Set<unknown>()
  const { addEventListener, removeEventListener } = globalThis

  using _add = stub(globalThis, 'addEventListener', (...args: Parameters<typeof addEventListener>) => {
    listeners.add(args[1])
    addEventListener(...args)
  })
  using _remove = stub(
    globalThis,
    'removeEventListener',
    (...args: Parameters<typeof removeEventListener>) => {
      listeners.delete(args[1])
      removeEventListener(...args)
    }
  )

  try {
    fn(logsPath)

    const log = [...Deno.readDirSync(logsPath)]
      .map(({ name }) => Deno.readTextFileSync(`${logsPath}/${name}`))
      .join('')

    return { log, listeners: listeners.size }
  } finally {
    Deno.removeSync(logsPath, { recursive: true })
  }
}

/** The arguments of {@link toModelsArgs}, and a generator that logs a line for each model. */
const toLoggedArgs = (events: string[], logsPath: string): StepsArgs => ({
  ...toTransformArgs({
    document: modelsDocument,
    onModel: ({ ref, context }) => {
      events.push(`run ${ref.refName}`)
      context.logger.info(`logged ${ref.refName}`)
    }
  }),
  logsPath
})

Deno.test('toArtifactsSteps - a run that is stopped runs no more generators and closes its log file', () => {
  const events: string[] = []

  const { log, listeners } = withLogFile(logsPath => {
    const steps = toArtifactsSteps(toLoggedArgs(events, logsPath))

    assertEquals(steps.next().done, false)
    // The log file writes its lines when it is closed.
    assertEquals([...Deno.readDirSync(logsPath)].map(({ name }) => Deno.readTextFileSync(`${logsPath}/${name}`)), [''])

    stop(steps)

    assertEquals(steps.next().done, true)
  })

  assertEquals(events, ['run Alpha'])
  assertStringIncludes(log, 'logged Alpha')
  assertEquals(listeners, 0)
})

Deno.test('toArtifactsSteps - a run that is stopped at a file of the end closes its log file', () => {
  const { log, listeners } = withLogFile(logsPath => {
    const steps = toArtifactsSteps({ ...toLoggedArgs([], logsPath), inspect: true })

    steps.next()
    stop(steps)
  })

  assertStringIncludes(log, 'logged Delta')
  assertEquals(listeners, 0)
})

Deno.test('toArtifactsSteps - a run opens and runs nothing before the first step', () => {
  const events: string[] = []
  const opened: string[] = []

  withLogFile(logsPath => {
    const steps = toArtifactsSteps(toLoggedArgs(events, logsPath))

    opened.push(...[...Deno.readDirSync(logsPath)].map(({ name }) => name))
    stop(steps)
  })

  assertEquals([...events, ...opened], [])
})

Deno.test('toArtifactsSteps - a run that fails gives no file after the failure, and has none', () => {
  const events: string[] = []
  const args = toModelsArgs(events, 'Gamma')
  const { files, result } = toSteps(args)

  // The other subjects still run, so that the run names every one that failed.
  assertEquals(events, names.map(name => `run ${name}`))
  assertEquals(files.map(({ path }) => path), [modelFile('Alpha'), modelFile('Beta')])
  assertEquals(toRunFailed(result).length, 1)
  assertEquals(result.manifest.files, {})
  assertEquals(result.artifacts, {})
})

for (const [label, atTheEnd] of [
  ['attribution.postPass', { attribution: { postPass: { parser: oxcAdapter, schemaSrc: 'openapi.json' } } }],
  ['inspect', { inspect: true }]
] satisfies [string, Partial<StepsArgs>][]) {
  Deno.test(`toArtifactsSteps - a run with ${label} gives every file after the last subject`, () => {
    const events: string[] = []
    const args = { ...toModelsArgs(events), ...atTheEnd }
    const files: ArtifactStep[] = []
    const steps = toArtifactsSteps(args)
    let step = steps.next()

    while (!step.done) {
      events.push(`give ${step.value.path}`)
      files.push(step.value)
      step = steps.next()
    }

    assertEquals(events, [
      ...names.map(name => `run ${name}`),
      ...names.map(name => `give ${modelFile(name)}`)
    ])

    const plain = toArtifacts(args)

    assertEquals(step.value.artifacts, {})

    assertEquals(Object.fromEntries(files.map(({ path, content }) => [path, content])), plain.artifacts)
    assert(plain.sidecars !== undefined || plain.inspection !== undefined)
    assertEquals(step.value.sidecars, plain.sidecars)
    assertEquals(step.value.generationMap, plain.generationMap)
    assertEquals(step.value.inspection, plain.inspection)
  })
}

// A file of the end is given after the generate phase, and the others in it.
for (const [label, inspect] of [
  ['before the end', false],
  ['at the end', true]
] satisfies [string, boolean][]) {
  Deno.test(`toArtifacts - an onArtifact that throws ${label} fails the run in render, and gets no more files`, () => {
    const paths: string[] = []

    const { log, listeners } = withLogFile(logsPath => {
      const result = toArtifacts({
        ...toLoggedArgs([], logsPath),
        inspect,
        onArtifact: path => {
          paths.push(path)

          throw new Error('disk is full')
        }
      })

      assertEquals(
        toRunFailed(result).map(({ message }) => message),
        ['render phase failed: disk is full']
      )
      assertEquals(result.manifest.files, {})
    })

    assertEquals(paths, [modelFile('Alpha')])
    assertStringIncludes(log, 'disk is full')
    assertEquals(listeners, 0)
  })
}
