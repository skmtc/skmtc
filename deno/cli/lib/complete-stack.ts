/**
 * Plans what a command that adds generators writes to `deno.json`: the
 * generators it names, each generator that the stack then needs and does
 * not have, and one core for all of them. It changes no project file.
 */

import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import { ensureCorePin } from '@/lib/ensure-worker-deps.ts'
import { Jsr, type MetaRead } from '@/lib/jsr.ts'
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
 * The versions of the added generators decide each other in a circle: each
 * plan makes a generator resolve a version that gives another plan.
 */
export class UnsettledStackError extends Error {
  constructor(plans: string[]) {
    super(
      [
        'Could not decide the versions of the generators to add. Each of these leads to the next, and the last to the first:',
        ...plans.map(plan => `  ${plan}`),
        'Name one of these generators in the command, with its version. The project was not changed.'
      ].join('\n')
    )
    this.name = 'UnsettledStackError'
  }
}

/** The planned stack was written and did not build. */
export class StackBuildError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
    this.name = 'StackBuildError'
  }

  /**
   * The error to show once the project's files are back. A fix that the
   * build's own message gives, such as a change to the pins, then has
   * nothing to change.
   */
  toRestored(): StackBuildError {
    return new StackBuildError(
      new Error(
        [
          this.message,
          '',
          "The project's files are as they were before this command, so nothing was added to the project.",
          'Run this command again when the cause is fixed. If the versions do not agree, name versions that do.'
        ].join('\n'),
        { cause: this.cause }
      )
    )
  }
}

/**
 * Whether the error says why a stack could not be completed or built. Its
 * message is for the user, so a command prints it without a stack trace.
 */
export const isStackError = (
  error: unknown
): error is MissingGeneratorError | StackReadError | StackBuildError | UnsettledStackError =>
  error instanceof MissingGeneratorError ||
  error instanceof UnsettledStackError ||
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
  /** The plans that were read before, as {@link toPlanKey} gives them. */
  earlierPlans: string[]
}

/**
 * Reads the stack with what the command adds so far, until a read finds
 * exactly that. Each read is of the whole stack, so the result has the
 * generators that only an added generator needs. A generator or a version
 * that only an earlier plan needed is not in it.
 *
 * One version changes at a time, because the change can remove the reason
 * for another, or for a new generator. So a read looks at new generators
 * only when no version changes. A plan that comes back would go on without
 * an end, so it fails.
 *
 * @throws MissingGeneratorError when a generator cannot be added.
 * @throws UnsettledStackError when the versions decide each other in a circle.
 * @throws CoreConflictError when no core fits all of them.
 */
export const completeStack = async ({
  denoJson,
  named,
  replacedFolders = []
}: CompleteStackArgs): Promise<StackPlan> => {
  // One lookup for each generator, so its newest version cannot change
  // between two reads.
  const newestVersions = new Map<string, Promise<string>>()
  const toVersion = async (missing: MissingGenerator): Promise<string> => {
    const resolved = toHighestVersion(toRegistryVersions(missing.neededBy))
    if (resolved !== undefined) return resolved

    const newest = newestVersions.get(missing.generatorId) ?? readNewestVersion(missing)
    newestVersions.set(missing.generatorId, newest)
    return await newest
  }

  const plan = async ({ added, earlierPlans }: PlanArgs): Promise<StackPlan> => {
    // This core is only for the read. A later read can drop an added
    // generator, and a published one loads the core that its range gives.
    const planned = await toPlannedDenoJson({ denoJson, named, added, inCoreCheck: named })
    const addedIds = added.map(({ moduleName }) => moduleName)
    const missing = toNeeded({
      missing: await readMissing({ denoJson: planned, added: addedIds, replacedFolders }),
      addedIds
    })
    const kept = added.flatMap(({ moduleName, version }) => {
      const still = missing.find(({ generatorId }) => generatorId === moduleName)
      return still === undefined ? [] : [{ missing: still, version }]
    })
    const changed = await findChangedVersion({ kept, toVersion })

    const next =
      changed === undefined
        ? await toPlanWithNew({ missing, kept, toVersion, imports: planned.contents.imports })
        : kept.map(each =>
            toAddedForStack(each.missing === changed.missing ? changed : each)
          )

    if (toPlanKey(next) === toPlanKey(added)) {
      // One check for all of them, so the core cannot move to a version that
      // one of them cannot use.
      const inCoreCheck = [...named, ...(await toCoreRanges(next))]
      return {
        denoJson: await toPlannedDenoJson({ denoJson, named, added: next, inCoreCheck }),
        added: next
      }
    }

    const plans = [...earlierPlans, toPlanKey(added)]
    if (plans.includes(toPlanKey(next))) {
      throw new UnsettledStackError(plans.slice(plans.indexOf(toPlanKey(next))))
    }

    return await plan({ added: next, earlierPlans: plans })
  }

  return await plan({ added: [], earlierPlans: [] })
}

/** A missing generator, with a version of it. */
type MissingVersion = {
  missing: MissingGenerator
  version: string
}

type ToVersionFn = (missing: MissingGenerator) => Promise<string>

type FindChangedVersionArgs = {
  /** The generators of the plan that the project still needs, with their versions in it. */
  kept: MissingVersion[]
  toVersion: ToVersionFn
}

/**
 * The first generator of the plan that has another version now. One that a
 * generator resolves comes first: the change can drop one whose newest
 * version would need a lookup.
 */
const findChangedVersion = async ({
  kept,
  toVersion
}: FindChangedVersionArgs): Promise<MissingVersion | undefined> => {
  const isResolved = ({ missing }: MissingVersion) =>
    toRegistryVersions(missing.neededBy).length > 0

  for (const { missing, version } of [
    ...kept.filter(isResolved),
    ...kept.filter(each => !isResolved(each))
  ]) {
    const current = await toVersion(missing)
    if (current !== version) return { missing, version: current }
  }

  return undefined
}

type ToPlanWithNewArgs = {
  missing: MissingGenerator[]
  kept: MissingVersion[]
  toVersion: ToVersionFn
  imports: Record<string, string> | undefined
}

/** The generators of the plan, and the new ones, each of which must be one that can be added. */
const toPlanWithNew = async ({
  missing,
  kept,
  toVersion,
  imports
}: ToPlanWithNewArgs): Promise<AddedForStack[]> => {
  // This also sees an added package whose entry has another id.
  missing.filter(({ hasEntry }) => !hasEntry).forEach(each => {
    assertCanAdd({ missing: each, imports })
  })

  return await Promise.all(
    missing.map(async each => {
      const version = kept.find(({ missing }) => missing === each)?.version
      return toAddedForStack({ missing: each, version: version ?? (await toVersion(each)) })
    })
  )
}

/** The same for plans that add the same versions. */
const toPlanKey = (added: AddedForStack[]): string =>
  added
    .map(({ moduleName, version }) => `${moduleName}@${version}`)
    .sort()
    .join(', ')

type ToNeededArgs = {
  missing: MissingGenerator[]
  addedIds: string[]
}

/**
 * The missing generators that the project needs, directly or through other
 * added ones. Two added generators that only need each other are not among
 * them, and neither counts as one that needs another.
 */
const toNeeded = ({ missing, addedIds }: ToNeededArgs): MissingGenerator[] => {
  const toCounted = (needed: MissingGenerator[]): MissingGenerator[] => {
    const neededIds = needed.map(({ generatorId }) => generatorId)
    const counted = missing.flatMap(each => {
      const neededBy = each.neededBy.filter(
        ({ generatorId }) => !addedIds.includes(generatorId) || neededIds.includes(generatorId)
      )
      return neededBy.length === 0 ? [] : [{ ...each, neededBy }]
    })

    return counted.length === needed.length ? counted : toCounted(counted)
  }

  return toCounted([])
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

/** Bound on each step of a read that can download. A first download can be slow. */
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000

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
  const folders = workspace?.filter(folder => !replacedFolders.includes(folder))
  // Deno refuses an empty workspace.
  const written = folders?.length ? { ...contents, workspace: folders } : contents

  // The terminal UI adds generators to a project before it writes the folder.
  const isNewFolder = !(await exists(projectPath))
  await Deno.mkdir(projectPath, { recursive: true })
  const removeConfig = () =>
    Deno.remove(isNewFolder ? projectPath : configPath, { recursive: isNewFolder }).catch(error => {
      // It is already gone, which is what the removal is for.
      if (!(error instanceof Deno.errors.NotFound)) throw error
    })

  try {
    await Deno.writeTextFile(configPath, JSON.stringify(written))

    const missing = await findMissingGenerators({
      projectPath,
      configPath,
      // With its workspace, also when the read leaves every folder out: that
      // decides whether the project is a member of another one.
      contents: read.contents,
      countAsMissing: added,
      timeoutMs: DOWNLOAD_TIMEOUT_MS
    })
    await removeConfig()

    return missing
  } catch (error) {
    // This error says what went wrong, so one from the removal must not replace it.
    await removeConfig().catch(() => undefined)
    throw error
  }
}

const toAddedForStack = ({ missing, version }: MissingVersion): AddedForStack => ({
  moduleName: missing.generatorId,
  version,
  neededBy: missing.neededBy.map(({ generatorId, resolved }) => ({
    moduleName: generatorId,
    resolved: resolved.map(({ version }) => version)
  })),
  skipped: true
})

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
  const read: MetaRead =
    scopeName === null
      ? { type: 'unpublished' }
      : await Jsr.readMeta({ scopeName, packageName, timeoutMs: 10_000 })

  switch (read.type) {
    case 'found':
      return read.meta.latest
    case 'unpublished':
      throw new MissingGeneratorError(missing, 'the registry gave no published version of it.')
    case 'failed':
      throw new MissingGeneratorError(
        missing,
        `its versions could not be read. ${read.reason} Run the command again.`
      )
  }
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
