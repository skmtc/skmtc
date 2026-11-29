/**
 * In a run with `onArtifact`, a subject and its step go once the step has
 * run: the generate loop does not hold every step until it ends.
 *
 * Each test forces a garbage collection during the last model's or the
 * last operation's step, and reads after the run which subjects it collected. A finalizer, not a
 * `WeakRef`, watches each subject: a `WeakRef` made during the run keeps
 * its target until the run's job ends.
 */
import { assertEquals } from '@std/assert'
import { ModelSubject, OasOperationSubject } from '@/context/Subject.ts'
import { run, toDocument } from '@/test/dumpRun.ts'
import type { RunArgs } from '@/test/dumpRun.ts'
import { forceGc, nextJob } from '@/test/forceGc.ts'

const names = ['Alpha', 'Beta', 'Gamma', 'Delta']

const document = toDocument({
  openapi: '3.0.3',
  info: { title: 'Subjects go', version: '1' },
  paths: {},
  components: { schemas: Object.fromEntries(names.map(name => [name, { type: 'object' }])) }
})

/** The model keys of the subjects collected by a garbage collection during the step of the last model. */
const toCollectedDuringRun = async (onArtifact: RunArgs['onArtifact']): Promise<string[]> => {
  const toNamedModels = ModelSubject.prototype.toNamedModels
  const watched = new Set<string>()
  const collected: string[] = []
  const finalizers = new FinalizationRegistry<string>(key => collected.push(key))

  ModelSubject.prototype.toNamedModels = function (this: ModelSubject) {
    if (!watched.has(this.refName)) {
      watched.add(this.refName)
      finalizers.register(this, this.refName)
    }

    return toNamedModels.call(this)
  }

  try {
    run({
      document,
      onArtifact,
      onModel: ({ ref }) => {
        if (ref.refName === names.at(-1)) {
          forceGc()
        }
      }
    })
  } finally {
    ModelSubject.prototype.toNamedModels = toNamedModels
  }

  // The finalizers of what that collection found run once the run's job has ended.
  await nextJob()

  assertEquals(watched.size, names.length)

  return collected
}

Deno.test('toArtifacts - in a run with onArtifact, a subject goes once its step has run', async () => {
  const collected = await toCollectedDuringRun(() => {})

  // Every model before the last has run, and the last one's step is running.
  assertEquals(collected.toSorted(), ['Alpha', 'Beta', 'Gamma'])
})

const paths = ['/a', '/b', '/c', '/d']

// No models: each operation step waits for none, so each is a later step that the order groups.
const operationsDocument = toDocument({
  openapi: '3.0.3',
  info: { title: 'Operations go', version: '1' },
  paths: Object.fromEntries(paths.map(path => [path, { get: { responses: { '204': { description: 'ok' } } } }]))
})

Deno.test('toArtifacts - in a run with onArtifact, an operation subject goes once its step has run', async () => {
  const toNamedModels = OasOperationSubject.prototype.toNamedModels
  const watched = new Set<string>()
  const collected: string[] = []
  const finalizers = new FinalizationRegistry<string>(path => collected.push(path))

  OasOperationSubject.prototype.toNamedModels = function (this: OasOperationSubject, reach) {
    if (!watched.has(this.path)) {
      watched.add(this.path)
      finalizers.register(this, this.path)
    }

    return toNamedModels.call(this, reach)
  }

  try {
    run({
      document: operationsDocument,
      onArtifact: () => {},
      onOperation: ({ operation }) => {
        if (operation.path === paths.at(-1)) {
          forceGc()
        }
      }
    })
  } finally {
    OasOperationSubject.prototype.toNamedModels = toNamedModels
  }

  await nextJob()

  assertEquals(watched.size, paths.length)
  // Every operation before the last has run, and the last one's step is running.
  assertEquals(collected.toSorted(), ['/a', '/b', '/c'])
})
