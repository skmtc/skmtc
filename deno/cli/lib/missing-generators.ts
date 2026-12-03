/**
 * Finds the generators that a project needs and does not have: each one
 * whose projection an entry of the stack declares in `projections`. Core
 * fails a run when one is missing. `install`, `clone` and `doctor` all ask
 * {@link findMissingGenerators}.
 *
 * It reads the entries themselves, also those that `settings.skip` names
 * whole: another generator can insert the projection of a skipped one,
 * which then inserts its own. It does not read package imports, because a
 * generator can import a package and insert nothing from it.
 */

import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { toFileUrl } from '@std/path/to-file-url'
import { compare } from '@std/semver/compare'
import { parse } from '@std/semver/parse'
import type { RootDenoJson } from '@skmtc/core/DenoJson'
import * as v from 'valibot'
import { findEnclosingWorkspace } from '@/lib/enclosing-workspace.ts'
import { bundleOutsideProject } from '@/lib/create-bundle.ts'
import {
  type ImportResolver,
  readModuleGraph,
  type ResolvedCopy,
  toImportResolver
} from '@/lib/duplicate-packages.ts'
import { toGeneratorIds } from '@/lib/root-deno-json.ts'

/** A generator whose entry declares a projection of a missing generator. */
export type NeedingGenerator = {
  generatorId: string
  /** Its own version, when a registry serves it. */
  version?: string
  /** The copies of the missing generator that it resolves. */
  resolved: ResolvedCopy[]
}

/** A generator that the stack needs and does not have. */
export type MissingGenerator = {
  generatorId: string
  neededBy: NeedingGenerator[]
  /** Whether an entry has its id. Only true for a generator that counts as missing. */
  hasEntry: boolean
}

/** The versions of a missing generator that a project can pin. */
export const toRegistryVersions = (neededBy: NeedingGenerator[]): string[] =>
  neededBy
    .flatMap(({ resolved }) => resolved)
    .flatMap(({ registryVersion }) => (registryVersion === undefined ? [] : [registryVersion]))

export const toHighestVersion = (versions: string[]): string | undefined =>
  versions.toSorted((left, right) => compare(parse(right), parse(left)))[0]

type FindMissingGeneratorsArgs = {
  projectPath: string
  /** The `deno.json` to read the stack with: the project's, or one beside it that a command plans to write. */
  configPath: string
  /** The contents of that `deno.json`. */
  contents: RootDenoJson
  /**
   * Generators in the imports that count as missing: the ones that the
   * command adds because another generator needs them.
   */
  countAsMissing?: string[]
  /** Bound on each step that can download: `deno info`, then `deno bundle`. */
  timeoutMs: number
  /** Bound on running the entries, {@link RUN_TIMEOUT_MS} unless a test needs a shorter one. */
  runTimeoutMs?: number
}

export type FindMissingGeneratorsFn = (
  args: FindMissingGeneratorsArgs
) => Promise<MissingGenerator[]>

const ENTRY_NAME = 'stack.ts'

/** Bound on running the entries. They are built by then, and the worker has no network. */
const RUN_TIMEOUT_MS = 10_000

/**
 * Every missing generator, with the generators that need it. It builds and
 * runs the entries in a temporary directory, with a copy of `deno.lock`, so
 * it writes nothing to the project. Throws when the entries do not load.
 */
export const findMissingGenerators: FindMissingGeneratorsFn = async ({
  projectPath,
  configPath,
  contents,
  countAsMissing = [],
  timeoutMs,
  runTimeoutMs = RUN_TIMEOUT_MS
}) => {
  const imports = contents.imports ?? {}
  const importNames = toGeneratorIds(imports)
  if (importNames.length === 0) return []

  const directory = await Deno.makeTempDir({ prefix: 'skmtc-stack-' })

  try {
    const entryPath = join(directory, ENTRY_NAME)
    await Deno.writeTextFile(
      entryPath,
      toStackEntry({ importNames, hasCore: imports['@skmtc/core'] !== undefined })
    )

    // The imports of a workspace member do not apply to the entry here.
    const workspace = await findEnclosingWorkspace({ projectPath, contents }).catch(error => {
      throw new StackReadError(error instanceof Error ? error.message : String(error))
    })
    const workspaceConfigPath = join(directory, 'deno.json')
    if (workspace !== undefined) {
      await Deno.writeTextFile(workspaceConfigPath, JSON.stringify(workspace.toConfig(imports)))
    }

    // The versions come from the lock that the project's own build uses.
    // The copy takes what the lock does not hold yet.
    const lockPath = workspace?.lockPath ?? join(projectPath, 'deno.lock')
    const temporaryLockPath = join(directory, 'deno.lock')
    if (await exists(lockPath, { isFile: true })) {
      await (workspace === undefined
        ? Deno.copyFile(lockPath, temporaryLockPath)
        : copyWorkspaceLock(lockPath, temporaryLockPath))
    }
    const resolutionArgs = [
      '--config',
      workspace === undefined ? configPath : workspaceConfigPath,
      '--lock',
      temporaryLockPath,
      '--frozen=false',
      '--node-modules-dir=none'
    ]

    const read = await readModuleGraph({ entryPath, resolutionArgs, timeoutMs })
    if (read.type === 'unavailable') {
      throw new StackReadError(read.reason)
    }
    const resolver = toImportResolver({ graph: read.graph, projectPath, entryPath })
    if (resolver.failure !== undefined) {
      throw new StackReadError(toFailureText(resolver.failure))
    }

    await bundleOutsideProject({
      directory,
      entryName: ENTRY_NAME,
      resolutionArgs,
      projectPath,
      timeoutMs
    }).catch(error => {
      throw new StackReadError(error instanceof Error ? error.message : String(error))
    })
    const runnerPath = join(directory, 'run.js')
    await Deno.writeTextFile(runnerPath, STACK_RUNNER)
    const entries = await runStackEntry({
      runnerUrl: toFileUrl(runnerPath).href,
      importNames,
      runTimeoutMs
    })

    return toMissingGenerators({ entries, resolver, countAsMissing })
  } finally {
    // A temporary folder that stays does no harm, and an error here would
    // replace the one that says what went wrong.
    await Deno.remove(directory, { recursive: true }).catch(() => undefined)
  }
}

/**
 * Copies a lock without its `workspace` part, which lists what each member
 * imports. The read's config has no members, so Deno would take their
 * imports as removed, and resolve them again to newer versions.
 */
const copyWorkspaceLock = async (lockPath: string, copyPath: string): Promise<void> => {
  const text = await Deno.readTextFile(lockPath)
  await Deno.writeTextFile(copyPath, toLockWithoutWorkspace(text))
}

const toLockWithoutWorkspace = (text: string): string => {
  try {
    const { workspace: _workspace, ...lock } = v.parse(
      v.record(v.string(), v.unknown()),
      JSON.parse(text)
    )
    return JSON.stringify(lock)
  } catch {
    // Deno says what is wrong with it.
    return text
  }
}

/** The generators of a project could not be loaded to read their `projections`. */
export class StackReadError extends Error {
  constructor(reason: string) {
    super(`Could not load the project's generators: ${reason}`)
    this.name = 'StackReadError'
  }
}

const toFailureText = ({ message, importedBy }: NonNullable<ImportResolver['failure']>): string =>
  importedBy.length === 0 ? message : `${message} (imported by ${importedBy.join(', ')})`

type ToStackEntryArgs = {
  importNames: string[]
  hasCore: boolean
}

/**
 * The module that posts what each entry declares. Like the project's
 * `worker.ts`, it imports core first, so that core ranges settle on the
 * project's pin. It asks nothing of core's own worker, so it reads a
 * project on any core.
 */
const toStackEntry = ({ importNames, hasCore }: ToStackEntryArgs): string =>
  [
    ...(hasCore ? [`import '@skmtc/core'`] : []),
    ...importNames.map((name, index) => `import entry${index} from '${name}'`),
    '',
    'self.postMessage([',
    ...importNames.map(
      (name, index) =>
        `  { importName: '${name}', id: entry${index}.id, ` +
        `declaredIds: (entry${index}.projections ?? []).map(({ id }) => id) },`
    ),
    '])',
    ''
  ].join('\n')

/**
 * Loads the bundle and posts an error that it throws. Deno prints the stack
 * trace of an error that a worker does not catch.
 */
const STACK_RUNNER = `
try {
  await import('./bundle.js')
} catch (error) {
  self.postMessage({ error: error instanceof Error ? error.message : String(error) })
}
`

const stackFailureSchema = v.object({ error: v.string() })

const stackEntriesSchema = v.array(
  v.object({
    /** The generator's name in `deno.json#imports`. */
    importName: v.string(),
    id: v.string(),
    /** The id of each projection in the entry's `projections`. */
    declaredIds: v.array(v.string())
  })
)

type StackEntry = v.InferOutput<typeof stackEntriesSchema>[number]

type RunStackEntryArgs = {
  /** The {@link STACK_RUNNER}, beside the bundle. */
  runnerUrl: string
  /** The generators that it loads, for the error message. */
  importNames: string[]
  /** How long the entries may take to load. */
  runTimeoutMs: number
}

/** Runs the bundle with the permissions that `describe` gives a worker. */
const runStackEntry = async ({
  runnerUrl,
  importNames,
  runTimeoutMs
}: RunStackEntryArgs): Promise<StackEntry[]> => {
  const worker = new Worker(runnerUrl, {
    type: 'module',
    deno: { permissions: { read: true, net: false, write: false, env: true, run: false } }
  })
  const { promise, resolve, reject } = Promise.withResolvers<StackEntry[]>()
  const timer = setTimeout(
    () =>
      reject(
        new StackReadError(
          `an entry did not finish loading in ${runTimeoutMs / 1000} seconds. It can have a ` +
            `top-level \`await\` that never settles, or a loop that does not end. ` +
            `The entries are of ${importNames.join(', ')}.`
        )
      ),
    runTimeoutMs
  )

  worker.onmessage = ({ data }: MessageEvent) => {
    if (v.is(stackEntriesSchema, data)) {
      resolve(data)
    } else if (v.is(stackFailureSchema, data)) {
      reject(new StackReadError(data.error))
    } else {
      reject(new StackReadError('an entry or one of its projections has no id.'))
    }
  }
  worker.onerror = event => {
    // Without this, the error in the worker also ends this process.
    event.preventDefault()
    reject(new StackReadError(event.message))
  }

  try {
    return await promise
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}

type ToMissingGeneratorsArgs = {
  entries: StackEntry[]
  resolver: ImportResolver
  countAsMissing: string[]
}

const toMissingGenerators = ({
  entries,
  resolver,
  countAsMissing
}: ToMissingGeneratorsArgs): MissingGenerator[] => {
  const stackIds = entries.map(({ id }) => id).filter(id => !countAsMissing.includes(id))
  const missingIds = new Set(
    entries.flatMap(({ declaredIds }) => declaredIds).filter(id => !stackIds.includes(id))
  )

  return Array.from(missingIds).flatMap(generatorId => {
    // An added generator declares its own projections. It does not need itself.
    const neededBy = entries
      .filter(
        ({ importName, declaredIds }) =>
          importName !== generatorId && declaredIds.includes(generatorId)
      )
      .map(({ importName }) => ({
        generatorId: importName,
        version: resolver.toImportedCopy(importName)?.registryVersion,
        resolved: resolver.toResolvedCopies(importName, generatorId)
      }))

    const hasEntry = entries.some(({ id }) => id === generatorId)

    return neededBy.length === 0 ? [] : [{ generatorId, neededBy, hasEntry }]
  })
}
