/**
 * Plans what a command that adds generators writes to `deno.json`: the
 * generators it names, each generator that the stack then needs and does
 * not have, and one core for all of them. It changes no project file.
 */

import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { compare } from '@std/semver/compare'
import { parse } from '@std/semver/parse'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import type { ResolvedCopy } from '@/lib/duplicate-packages.ts'
import { ensureCorePin } from '@/lib/ensure-worker-deps.ts'
import { Jsr } from '@/lib/jsr.ts'
import {
  findMissingGenerators,
  type MissingGenerator,
  StackReadError
} from '@/lib/missing-generators.ts'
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
 * Whether the error says why a stack could not be completed. Its message is
 * for the user, so a command prints it without a stack trace.
 */
export const isStackError = (
  error: unknown
): error is MissingGeneratorError | StackReadError =>
  error instanceof MissingGeneratorError || error instanceof StackReadError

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

/**
 * Reads the stack with what the command adds so far, until a read finds
 * nothing to add. Each read is of the whole stack, so the result has the
 * generators that only an added generator needs.
 *
 * @throws MissingGeneratorError when a generator cannot be added.
 * @throws CoreConflictError when no core fits all of them.
 */
export const completeStack = async ({
  denoJson,
  named,
  replacedFolders = []
}: CompleteStackArgs): Promise<StackPlan> => {
  const plan = async (added: AddedForStack[]): Promise<StackPlan> => {
    const planned = await toPlannedDenoJson({ denoJson, named, added })
    const missing = await readMissing({
      denoJson: planned,
      added: added.map(({ moduleName }) => moduleName),
      replacedFolders
    })
    const next = mergeAdded(
      added,
      await Promise.all(missing.map(each => toAddedForStack({ missing: each, added, planned })))
    )

    return toVersionList(next) === toVersionList(added)
      ? { denoJson: planned, added: next }
      : await plan(next)
  }

  return await plan([])
}

/** The plans differ when this does. A version only goes up, so the reads come to an end. */
const toVersionList = (added: AddedForStack[]): string =>
  added.map(({ moduleName, version }) => `${moduleName}@${version}`).join(' ')

const mergeAdded = (added: AddedForStack[], found: AddedForStack[]): AddedForStack[] =>
  Array.from(new Map([...added, ...found].map(each => [each.moduleName, each])).values())

type ToPlannedDenoJsonArgs = {
  denoJson: RootDenoJson
  named: NamedGenerator[]
  added: AddedForStack[]
}

const toPlannedDenoJson = async ({
  denoJson,
  named,
  added
}: ToPlannedDenoJsonArgs): Promise<RootDenoJson> => {
  const planned = denoJson.toCopy()
  const addedWithRanges = await Promise.all(
    added.map(async ({ moduleName, version, neededBy }) => ({
      generatorId: moduleName,
      version,
      range: await readPublishedCoreRange(`jsr:${moduleName}@${version}`),
      neededBy: neededBy.map(({ moduleName }) => moduleName)
    }))
  )

  // One check for all of them, from the project's own pin each time, so the
  // core cannot move to a version that one of them cannot use.
  await reconcileCorePin({ denoJson: planned, adding: [...named, ...addedWithRanges] })

  const pins = [...named, ...addedWithRanges]
  pins.forEach(({ generatorId, version }) =>
    planned.addImport(generatorId, `jsr:${generatorId}@${version}`)
  )

  return planned
}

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
  const configPath = join(projectPath, `.skmtc-stack-${crypto.randomUUID()}.json`)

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
    await Deno.remove(isNewFolder ? projectPath : configPath, { recursive: isNewFolder })
  }
}

type ToAddedForStackArgs = {
  missing: MissingGenerator
  added: AddedForStack[]
  planned: RootDenoJson
}

/** The missing generator, at the highest version that a generator that needs it resolves. */
const toAddedForStack = async ({
  missing,
  added,
  planned
}: ToAddedForStackArgs): Promise<AddedForStack> => {
  const { generatorId, neededBy } = missing
  const earlier = added.find(({ moduleName }) => moduleName === generatorId)

  if (!missing.hasEntry) {
    assertCanAdd({ missing, imports: planned.contents.imports })
  }

  const versions = [
    ...(earlier === undefined ? [] : [earlier.version]),
    ...toRegistryVersions(neededBy.flatMap(({ resolved }) => resolved))
  ]

  return {
    moduleName: generatorId,
    version: toHighest(versions) ?? (await readNewestVersion(missing)),
    neededBy: neededBy.map(({ generatorId, resolved }) => ({
      moduleName: generatorId,
      resolved: resolved.map(({ version }) => version)
    })),
    skipped: true
  }
}

const toRegistryVersions = (copies: ResolvedCopy[]): string[] =>
  copies.flatMap(({ registryVersion }) => (registryVersion === undefined ? [] : [registryVersion]))

const toHighest = (versions: string[]): string | undefined =>
  versions.toSorted((left, right) => compare(parse(right), parse(left)))[0]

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

  if (copies.length > 0 && toRegistryVersions(copies).length === 0) {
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
