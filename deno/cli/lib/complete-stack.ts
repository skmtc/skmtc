/**
 * Plans what a command that adds generators writes to `deno.json`: the
 * generators it names, each generator that the stack then needs and does
 * not have, and one core for all of them. It changes no project file.
 */

import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import { ensureCorePin } from '@/lib/ensure-worker-deps.ts'
import { Jsr } from '@/lib/jsr.ts'
import {
  findMissingGenerators,
  type MissingGenerator,
  StackReadError,
  toHighestVersion,
  toRegistryVersions
} from '@/lib/missing-generators.ts'
import { toStackConfigName } from '@/lib/stack-config-name.ts'
import { RootDenoJson, toGeneratorIds } from '@/lib/root-deno-json.ts'
import { type AddedGenerator, readPublishedCoreRange, reconcileCorePin } from '@/lib/stack-core.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'

/** A generator that the command names, with its published version. */
export type NamedGenerator = AddedGenerator & {
  version: string
}

/** A generator that the command adds because other generators need it. */
export type AddedForStack = {
  moduleName: string
  version: string
  /** Each generator that needs it, with the versions of it that the generator resolves. */
  neededBy: { moduleName: string; resolved: string[] }[]
  /** The command puts every generator it adds in `settings.skip`. */
  skipped: true
}

export type CompletedStack = {
  added: AddedForStack[]
  /** The generators that the command names and that `settings.skip` still names whole. */
  stillSkipped: string[]
}

/** A generator that the stack needs cannot be added. */
export class MissingGeneratorError extends Error {
  constructor(
    { generatorId, neededBy }: Pick<MissingGenerator, 'generatorId' | 'neededBy'>,
    reason: string
  ) {
    const needing = neededBy.map(({ generatorId }) => generatorId).join(', ')
    super(
      `Could not add ${generatorId}, which ${needing} needs: ${reason}\n` +
        'The project was not changed.'
    )
    this.name = 'MissingGeneratorError'
  }
}

/**
 * The planned stack was written and did not build. The command then puts
 * the project's files back, so a fix that the build's own message gives,
 * such as a change to the pins, has nothing to change.
 */
export class StackBuildError extends Error {
  constructor(cause: unknown) {
    super(
      [
        cause instanceof Error ? cause.message : String(cause),
        '',
        "The project's files are as they were before this command, so nothing was added to the project.",
        'Run this command again when the cause is fixed. If the versions do not agree, name versions that do.'
      ].join('\n'),
      { cause }
    )
    this.name = 'StackBuildError'
  }
}

/**
 * Whether the error says why a stack could not be completed or built. Its
 * message is for the user, so a command prints it without a stack trace.
 */
export const isStackError = (
  error: unknown
): error is MissingGeneratorError | StackReadError | StackBuildError =>
  error instanceof MissingGeneratorError ||
  error instanceof StackReadError ||
  error instanceof StackBuildError

type CompleteStackArgs = {
  /** The project's `deno.json`. It is not changed. */
  denoJson: RootDenoJson
  named: NamedGenerator[]
  /**
   * Folders that the command replaces. Deno loads a workspace folder in
   * place of the same published version, so these are left out to read the
   * published one.
   */
  replacedFolders?: string[]
}

type StackPlan = {
  /** `deno.json` with every named and added generator as a published one, and their core. */
  denoJson: RootDenoJson
  added: AddedForStack[]
}

type PlanArgs = {
  added: AddedForStack[]
  /** Module name → the lowest version to add, when an earlier read found a higher one. */
  minimumVersions: Map<string, string>
}

/**
 * Reads the stack with what the command adds so far, until a read finds
 * nothing to add. Each read is of the whole stack, so the result has the
 * generators that only an added generator needs.
 *
 * When a read finds a higher version of an added generator, the plan starts
 * again with that version: the lower one can need generators that the
 * higher one does not. A version only goes up, so this comes to an end.
 *
 * @throws MissingGeneratorError when a generator cannot be added.
 * @throws CoreConflictError when no core fits all of them.
 */
export const completeStack = async ({
  denoJson,
  named,
  replacedFolders = []
}: CompleteStackArgs): Promise<StackPlan> => {
  const plan = async ({ added, minimumVersions }: PlanArgs): Promise<StackPlan> => {
    // This core is only for the read. A later read can drop an added
    // generator, and a published one loads the core that its range gives.
    const planned = await toPlannedDenoJson({ denoJson, named, added, inCoreCheck: named })
    const missing = await readMissing({
      denoJson: planned,
      added: added.map(({ moduleName }) => moduleName),
      replacedFolders
    })
    const addedVersions = new Map(added.map(({ moduleName, version }) => [moduleName, version]))
    const found = await Promise.all(
      missing.map(each =>
        toAddedForStack({
          missing: each,
          minimumVersion:
            addedVersions.get(each.generatorId) ?? minimumVersions.get(each.generatorId),
          planned
        })
      )
    )

    const raised = found.filter(({ moduleName, version }) => {
      const addedVersion = addedVersions.get(moduleName)
      return addedVersion !== undefined && addedVersion !== version
    })
    if (raised.length > 0) {
      return await plan({
        added: [],
        minimumVersions: new Map([
          ...minimumVersions,
          ...raised.map(({ moduleName, version }): [string, string] => [moduleName, version])
        ])
      })
    }

    const next = Array.from(
      new Map([...added, ...found].map(each => [each.moduleName, each])).values()
    )
    if (next.length > added.length) {
      return await plan({ added: next, minimumVersions })
    }

    // One check for all of them, so the core cannot move to a version that
    // one of them cannot use.
    const inCoreCheck = [...named, ...(await toCoreRanges(next))]
    return {
      denoJson: await toPlannedDenoJson({ denoJson, named, added: next, inCoreCheck }),
      added: next
    }
  }

  return await plan({ added: [], minimumVersions: new Map() })
}

type ToPlannedDenoJsonArgs = {
  /** The project's `deno.json`. The core check starts from its pin each time. */
  denoJson: RootDenoJson
  named: NamedGenerator[]
  added: AddedForStack[]
  /** The generators in the core check, with the ones that stay. */
  inCoreCheck: AddedGenerator[]
}

const toPlannedDenoJson = async ({
  denoJson,
  named,
  added,
  inCoreCheck
}: ToPlannedDenoJsonArgs): Promise<RootDenoJson> => {
  const planned = denoJson.toCopy()
  await reconcileCorePin({ denoJson: planned, adding: inCoreCheck })

  const versions = [
    ...named.map(({ generatorId, version }) => ({ generatorId, version })),
    ...added.map(({ moduleName, version }) => ({ generatorId: moduleName, version }))
  ]
  versions.forEach(({ generatorId, version }) =>
    planned.addImport(generatorId, `jsr:${generatorId}@${version}`)
  )

  return planned
}

const toCoreRanges = (added: AddedForStack[]): Promise<AddedGenerator[]> =>
  Promise.all(
    added.map(async ({ moduleName, version, neededBy }) => ({
      generatorId: moduleName,
      range: await readPublishedCoreRange(`jsr:${moduleName}@${version}`),
      neededBy: neededBy.map(({ moduleName }) => moduleName)
    }))
  )

type ReadMissingArgs = {
  denoJson: RootDenoJson
  added: string[]
  replacedFolders: string[]
}

/**
 * Reads the stack of a `deno.json` that is not written yet. Its paths and
 * workspace folders are relative to the project, so it needs a file there
 * for the time of the read.
 */
const readMissing = async ({
  denoJson,
  added,
  replacedFolders
}: ReadMissingArgs): Promise<MissingGenerator[]> => {
  const projectPath = toProjectPath(denoJson.projectName)
  const configPath = join(projectPath, toStackConfigName())

  // The build adds a core pin when there is none, so the read has it too.
  const read = denoJson.toCopy()
  await ensureCorePin(read)
  const { workspace, ...contents } = read.contents
  const folders = workspace?.filter(folder => !replacedFolders.includes(folder)) ?? []

  // The terminal UI adds generators to a project before it writes the folder.
  const isNewFolder = !(await exists(projectPath))
  await Deno.mkdir(projectPath, { recursive: true })
  try {
    await Deno.writeTextFile(
      configPath,
      JSON.stringify(folders.length === 0 ? contents : { ...contents, workspace: folders })
    )

    return await findMissingGenerators({
      projectPath,
      configPath,
      imports: contents.imports,
      countAsMissing: added
    })
  } finally {
    // When the write failed there is no file, and its error is the one to throw.
    await Deno.remove(isNewFolder ? projectPath : configPath, { recursive: isNewFolder }).catch(
      error => {
        if (!(error instanceof Deno.errors.NotFound)) throw error
      }
    )
  }
}

type ToAddedForStackArgs = {
  missing: MissingGenerator
  minimumVersion: string | undefined
  planned: RootDenoJson
}

/** The missing generator, at the highest version that a generator that needs it resolves. */
const toAddedForStack = async ({
  missing,
  minimumVersion,
  planned
}: ToAddedForStackArgs): Promise<AddedForStack> => {
  const { generatorId, neededBy } = missing

  if (!missing.hasEntry) {
    assertCanAdd({ missing, imports: planned.contents.imports })
  }

  const version = toHighestVersion([
    ...(minimumVersion === undefined ? [] : [minimumVersion]),
    ...toRegistryVersions(neededBy)
  ])

  return {
    moduleName: generatorId,
    version: version ?? (await readNewestVersion(missing)),
    neededBy: neededBy.map(({ generatorId, resolved }) => ({
      moduleName: generatorId,
      resolved: resolved.map(({ version }) => version)
    })),
    skipped: true
  }
}

type AssertCanAddArgs = {
  missing: MissingGenerator
  imports: Record<string, string> | undefined
}

/**
 * Adding the package as an import must put the generator in the stack.
 * This also sees an added package whose entry has another id, because the
 * generator is then still missing with its package in the imports.
 */
const assertCanAdd = ({ missing, imports = {} }: AssertCanAddArgs) => {
  const { generatorId, neededBy } = missing
  const copies = neededBy.flatMap(({ resolved }) => resolved)

  if (generatorId in imports) {
    throw new MissingGeneratorError(
      missing,
      `the entry of the package ${imports[generatorId]} has another id.`
    )
  }

  if (
    parseModuleName(generatorId).scopeName === null ||
    toGeneratorIds({ [generatorId]: '' }).length === 0
  ) {
    throw new MissingGeneratorError(
      missing,
      'its id is not the name of a generator package (@scope/gen-name).'
    )
  }

  if (copies.length > 0 && toRegistryVersions(neededBy).length === 0) {
    throw new MissingGeneratorError(
      missing,
      `it is not loaded from the registry: ${copies.map(({ version }) => version).join(', ')}. ` +
        `Add ${generatorId} to the imports in the project's deno.json.`
    )
  }
}

/** For a generator whose id an entry declares, but whose package no module imports. */
const readNewestVersion = async (missing: MissingGenerator): Promise<string> => {
  const { scopeName, packageName } = parseModuleName(missing.generatorId)
  const meta =
    scopeName === null ? undefined : await Jsr.tryGetLatestMeta({ scopeName, packageName })

  if (meta === undefined) {
    throw new MissingGeneratorError(missing, 'the registry gave no published version of it.')
  }

  return meta.latest
}

type ToCompletedStackLinesArgs = CompletedStack & {
  projectName: string
}

/** What `install` and `clone` print about the generators that were added or are still skipped. */
export const toCompletedStackLines = ({
  added,
  stillSkipped,
  projectName
}: ToCompletedStackLinesArgs): string[] => [
  ...(added.length === 0
    ? []
    : [
        `Added ${added.length} generator(s) that other generators need, and put each in settings.skip:`,
        ...added.flatMap(toAddedLines)
      ]),
  ...(stillSkipped.length === 0
    ? []
    : [
        `Still skipped: ${stillSkipped.join(', ')}. To generate for every subject, ` +
          `remove it from settings.skip of "${projectName}".`
      ])
]

const toAddedLines = ({ moduleName, version, neededBy }: AddedForStack): string[] => {
  const needing = neededBy.map(({ moduleName }) => moduleName).join(', ')
  const resolved = new Set(neededBy.flatMap(({ resolved }) => resolved))

  return [
    `  - ${moduleName}@${version} (needed by ${needing})`,
    ...(resolved.size > 1
      ? [
          `    The generators that need it resolve different versions, and this is the highest: ` +
            neededBy
              .map(({ moduleName, resolved }) => `${moduleName} resolves ${resolved.join(', ')}`)
              .join('; ')
        ]
      : [])
  ]
}
