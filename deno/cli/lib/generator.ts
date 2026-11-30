import type { RootDenoJson } from '@/lib/root-deno-json.ts'
import { join } from '@std/path/join'
import { ensureFile } from '@std/fs/ensure-file'
import { exists } from '@std/fs/exists'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { OperationGenerator } from '@/lib/operation-generator.ts'
import { ModelGenerator } from '@/lib/model-generator.ts'
import { KotlinModelGenerator } from '@/lib/kotlin-model-generator.ts'
import { PackageDenoJson } from '@/lib/package-deno-json.ts'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'
import {
  packageDenoJson as packageDenoJsonSchema,
  type PackageDenoJson as PackageDenoJsonContents
} from '@skmtc/core/DenoJson'
import type { Manager } from '@/lib/manager.ts'
import type { Project } from '@/lib/project.ts'
import invariant from 'tiny-invariant'
import { toBareSpecifiers, type SourceFile } from '@/lib/to-bare-specifiers.ts'
import { Jsr } from '@/lib/jsr.ts'
import { CLONE_RECORD_KEY, toCloneRecord, toLiveImports, toRecordedImports } from '@/lib/clone-record.ts'
import { fetchRegistryItem, type RegistryGenerator } from '@/lib/registry.ts'
import {
  type GeneratorImports,
  ImportConflictError,
  isRootPackage,
  planRootImports
} from '@/lib/root-imports.ts'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import type { NamedGenerator } from '@/lib/complete-stack.ts'
import { readCoreRange, reconcileCorePin, toCorePin, toLocalDenoJsonPath } from '@/lib/stack-core.ts'
import { readCliCorePin } from '@/lib/doctor-headless.ts'

/**
 * The `@skmtc/core` range that the scaffold of `skmtc create` is written
 * for: the core minor of this CLI, as a caret range (`^0.<minor>.0`). Before
 * version 1 a minor of core is a breaking change, and a caret range of a 0.x
 * version stops at the next minor, so the range says exactly that. The
 * templates are released with the CLI, so they are written for its core.
 *
 * `null` when the CLI's own core range cannot be read: then nothing is checked.
 */
export const toScaffoldCoreRange = (): string | null => {
  const [major, minor] = (readCliCorePin() ?? '').split('.')

  return major === undefined || minor === undefined ? null : `^${major}.${minor}.0`
}

type ReconcileScaffoldCoreArgs = {
  denoJson: RootDenoJson
  generatorId: string
}

/**
 * Makes sure that the project can run the scaffold, before `skmtc create`
 * writes a file. The project has one core for all its generators. So this
 * plans that one pin for the generators the project has plus the scaffold's
 * range, and moves the pin when one core fits them all.
 *
 * @throws CoreConflictError when a generator of the project needs another core minor.
 */
export const reconcileScaffoldCore = ({ denoJson, generatorId }: ReconcileScaffoldCoreArgs) =>
  reconcileCorePin({ denoJson, adding: [{ generatorId, range: toScaffoldCoreRange() }] })

/**
 * The imports of the scaffold's own `deno.json`: the core range it is
 * written for. A later command reads the range there when it plans the
 * project's core, so it cannot move the project to a core that the scaffold
 * does not run on.
 *
 * Call it after {@link reconcileScaffoldCore}, which leaves a JSR core as an
 * exact pin that the range accepts. `undefined` when the project's core is a
 * local path or another specifier: a JSR range in the scaffold would put a
 * second core in the bundle.
 */
const toScaffoldImports = (denoJson: RootDenoJson): Record<string, string> | undefined => {
  const range = toScaffoldCoreRange()
  const core = denoJson.contents.imports?.['@skmtc/core']

  return range !== null && core !== undefined && toCorePin(core).type === 'exact'
    ? { '@skmtc/core': `jsr:@skmtc/core@${range}` }
    : undefined
}

type GeneratorArgs = {
  projectName: string
  scopeName: string
  packageName: string
  version: string
}

type CreateArgs = {
  projectName: string
  scopeName: string
  packageName: string
  version: string
}

type CloneArgs = {
  denoJson: RootDenoJson
  manager: Manager
  /**
   * When `true`, replace a generator that is already cloned: delete its
   * folder and clone the published version again (`--force`).
   */
  force?: boolean
}

type CloneGeneratorsArgs = CloneArgs & {
  generators: Generator[]
  /**
   * Plans `denoJson` for the downloaded versions, before any file is
   * written. The default plans their core only. `Project.cloneGenerators`
   * also adds the generators that the stack then needs.
   */
  planStack?: (named: NamedGenerator[]) => Promise<void>
}

type CloneResult = {
  /** Module name with scope, e.g. `@skmtc/gen-zod`. */
  moduleName: string
  /** The concrete JSR version that was downloaded. */
  version: string
}

/**
 * A published version, downloaded and rewritten in memory. Nothing is
 * written until every generator in the command has one and the core check
 * passes.
 */
type CloneDownload = {
  version: string
  /** The `@skmtc/core` range the version's `deno.json` names, `null` when none. */
  range: string | null
  /** Every file that is not a source file, as published. */
  otherFiles: SourceFile[]
  /** Source files with each versioned specifier rewritten to a bare one. */
  sourceFiles: SourceFile[]
  /** The published `deno.json`. */
  packageDenoJson: PackageDenoJsonContents
  /** The published imports, plus a pin for each bare name they did not name. */
  imports: Record<string, string>
}

type WriteCloneArgs = {
  denoJson: RootDenoJson
  manager: Manager
  download: CloneDownload
  /** Every generator the command clones: a clone resolves each one through the root. */
  cloning: string[]
  /** Delete the generator's folder first: `--force` over an existing clone. */
  replace: boolean
}

/** A JSR package name, so the folder a replace deletes is always one folder in the project. */
const PACKAGE_NAME = /^[a-z0-9][a-z0-9-]*$/

/**
 * The folder a clone would go in holds another generator, or no generator
 * at all. `--force` never deletes it: only a clone of the same generator is
 * replaced.
 */
export class FolderInUseError extends Error {
  constructor({ generatorId, folder, owner }: { generatorId: string; folder: string; owner: string | null }) {
    super(
      [
        owner === null
          ? `${folder} is not a clone of ${generatorId}: its deno.json names no package.`
          : `${folder} holds ${owner}, not ${generatorId}.`,
        `skmtc clone does not write ${generatorId} there, with or without --force. Move or remove that folder first.`
      ].join('\n')
    )
    this.name = 'FolderInUseError'
  }
}

/** The `name` in a folder's `deno.json`, `null` when it has none or the file cannot be read. */
const readPackageName = async (folder: string): Promise<string | null> => {
  try {
    const parsed: unknown = JSON.parse(await Deno.readTextFile(join(folder, 'deno.json')))
    return typeof parsed === 'object' && parsed !== null && 'name' in parsed && typeof parsed.name === 'string'
      ? parsed.name
      : null
  } catch {
    return null
  }
}

/**
 * A generator the command names is already cloned into the project. A clone
 * is a one-time copy for local edits, so replacing it takes `--force`.
 */
export class AlreadyClonedError extends Error {
  readonly generatorIds: string[]

  constructor(clones: { generatorId: string; folder: string }[]) {
    super(
      [
        `Already cloned: ${clones.map(({ generatorId, folder }) => `${generatorId} (${folder})`).join(', ')}.`,
        'Pass --force to replace it with the published version. This deletes the folder and its edits.'
      ].join('\n')
    )
    this.name = 'AlreadyClonedError'
    this.generatorIds = clones.map(({ generatorId }) => generatorId)
  }
}

type AddArgs = {
  project: Project
  generatorType: 'operation' | 'model'
  language?: 'typescript' | 'kotlin'
}

type CreateFilesArgs = {
  generatorPath: string
  project: Project
}

type PathOptions = {
  relative?: boolean
}

export class Generator {
  projectName: string
  scopeName: string
  packageName: string
  version: string

  private constructor({ projectName, scopeName, packageName, version }: GeneratorArgs) {
    this.projectName = projectName
    this.scopeName = scopeName
    this.packageName = packageName
    this.version = version
  }

  static create({ projectName, scopeName, packageName, version }: CreateArgs) {
    return new Generator({ projectName, scopeName, packageName, version })
  }

  async add({ project, generatorType, language = 'typescript' }: AddArgs) {
    // Before any file: a project on another core minor cannot run the scaffold.
    await reconcileScaffoldCore({ denoJson: project.rootDenoJson, generatorId: this.toModuleName() })

    const generatorPath = join(toProjectPath(project.name), this.packageName)
    await this.createFiles({ generatorPath, project })

    switch (generatorType) {
      case 'operation': {
        invariant(
          language === 'typescript',
          `--lang ${language} is not yet supported for operation generators`
        )

        const operationGenerator = new OperationGenerator(this)
        await operationGenerator.createOperationFiles(generatorPath)
        break
      }
      case 'model': {
        if (language === 'kotlin') {
          const kotlinModelGenerator = new KotlinModelGenerator(this)
          await kotlinModelGenerator.createModelFiles(generatorPath)
          break
        }

        const modelGenerator = new ModelGenerator(this)
        await modelGenerator.createModelFiles(generatorPath)
        break
      }
    }

    project.rootDenoJson.addImport(this.toModuleName(), this.toModPath({ relative: true }))
    project.rootDenoJson.addWorkspace(this.toPath({ relative: true }))
  }

  async createFiles({ generatorPath, project }: CreateFilesArgs) {
    await Deno.mkdir(generatorPath, { recursive: true })

    await ensureFile(join(generatorPath, 'mod.ts'))

    const packageDenoJson = PackageDenoJson.create(
      {
        path: join(generatorPath, 'deno.json'),
        contents: {
          name: this.toModuleName(),
          version: this.version,
          exports: './mod.ts',
          imports: toScaffoldImports(project.rootDenoJson),
          // Generator doctrine as live diagnostics: deno lint (and the
          // Deno LSP) picks the plugin up from here, so violations
          // surface at edit time with the rule text in the hint.
          lint: { plugins: ['jsr:@skmtc/lint-plugin@^0.1.0'] }
        }
      },
      project.manager
    )

    await packageDenoJson.write()
  }

  /**
   * Clones a published generator into the project as an editable local
   * generator, under `<project>/<packageName>/`. The version is the one
   * that `this.version` resolves to on JSR, the registry `install` uses.
   *
   * The source comes from the generator registry when it holds that
   * version, with bare imports ({@link toRegistryDownload}). If not, it
   * comes from JSR, which serves each bare import as a versioned `jsr:` /
   * `npm:` specifier: those are rewritten back to bare specifiers
   * ({@link downloadFromJsr}).
   *
   * The project's root `deno.json` gets each package the clone imports
   * (`planRootImports`) and the clone itself, so the project has one
   * version of each: one `@skmtc/core`, and a peer that was cloned earlier
   * resolves to its local copy. The clone's own `deno.json` keeps only
   * what {@link isRootImport} refuses.
   *
   * Returns the concrete resolved version so callers can surface it
   * to the user (e.g. `skmtc clone … → @scope/pkg@0.0.55`).
   */
  async clone({ denoJson, manager, force }: CloneArgs): Promise<CloneResult> {
    const [result] = await cloneGenerators({ generators: [this], denoJson, manager, force })
    return result
  }

  /**
   * The published version that `this.version` resolves to, in memory. The
   * source comes from the generator registry when it holds that version
   * (`lib/registry.ts`), and from JSR when it does not.
   */
  async download(): Promise<CloneDownload> {
    const version = await Jsr.getLatestVersion({
      scopeName: this.scopeName,
      packageName: this.packageName,
      semver: this.version
    })
    const item = await fetchRegistryItem({
      scopeName: this.scopeName,
      packageName: this.packageName,
      version
    })

    return item === null ? await this.downloadFromJsr(version) : await this.toRegistryDownload(item)
  }

  /** A registry item as a download. Its source has bare imports already. */
  async toRegistryDownload({ version, files, imports, generators }: RegistryGenerator): Promise<CloneDownload> {
    const packageDenoJson = parseOrExplain(
      packageDenoJsonSchema,
      JSON.parse(files.find(({ path }) => path === '/deno.json')?.content ?? '{}'),
      `deno.json of ${this.toModuleName()}@${version}`
    )
    // An imported generator is a published package, as in a JSR download.
    const generatorPins = generators.map(generator => {
      const { scopeName, packageName } = parseModuleName(generator)
      return [`${scopeName}/${packageName}`, `jsr:${generator}`]
    })
    const allImports = { ...imports, ...Object.fromEntries(generatorPins) }

    return {
      version,
      range: await readCoreRange({ imports: allImports }),
      otherFiles: files.filter(({ path }) => !isSourceFile(path)),
      sourceFiles: files.filter(({ path }) => isSourceFile(path)),
      packageDenoJson,
      imports: allImports
    }
  }

  /** `version`: the exact version, when the caller has resolved it already. */
  async downloadFromJsr(resolved?: string): Promise<CloneDownload> {
    const { files, version } = await Jsr.download(this, resolved)

    const packageDenoJson = parseOrExplain(
      packageDenoJsonSchema,
      JSON.parse(files['/deno.json'] ?? '{}'),
      `deno.json of ${this.toModuleName()}@${version}`
    )
    const publishedImports = packageDenoJson.imports ?? {}

    const downloaded = Object.entries(files).map(([path, content]) => ({ path, content }))
    const bare = await toBareSpecifiers({
      files: downloaded.filter(({ path }) => isSourceFile(path)),
      imports: publishedImports
    })

    // A published deno.json also pins what only the tests import, and JSR
    // serves no test file. Such a pin must not reach the project's root.
    const isImported = ([name]: [string, string]) =>
      bare.files.some(({ content }) => hasSpecifier(content, name))

    return {
      version,
      range: await readCoreRange(packageDenoJson),
      otherFiles: downloaded.filter(({ path }) => !isSourceFile(path)),
      sourceFiles: bare.files,
      packageDenoJson,
      imports: Object.fromEntries(Object.entries({ ...publishedImports, ...bare.pins }).filter(isImported))
    }
  }

  async writeClone({
    denoJson,
    manager,
    download,
    cloning,
    replace
  }: WriteCloneArgs): Promise<CloneResult> {
    const { version } = download

    if (replace) {
      invariant(PACKAGE_NAME.test(this.packageName), `Not a package name: ${this.packageName}`)
      // Files the new version dropped must not survive the replace.
      await Deno.remove(this.toPath({ relative: false }), { recursive: true })
    }

    // Pin the local generator to the actual version we just pulled, so
    // subsequent `skmtc list` / `doctor` calls can report it accurately.
    this.version = version

    const toClonePath = (path: string) => {
      return join(toProjectPath(this.projectName), this.packageName, path)
    }

    const writeFile = async ({ path, content }: SourceFile) => {
      await ensureFile(toClonePath(path))
      await Deno.writeTextFile(toClonePath(path), content)
    }

    // Every write ends before a failure is thrown, so that no write is still
    // adding files while the command puts the folder back.
    const writes = await Promise.allSettled(
      [...download.otherFiles, ...download.sourceFiles].map(writeFile)
    )
    const failedWrite = writes.find(write => write.status === 'rejected')
    if (failedWrite !== undefined) {
      throw failedWrite.reason
    }

    // The root holds every package the clone imports (`planRootImports`), so
    // the clone keeps only what `isRootImport` leaves, when the root does
    // not have that name. Every generator this command clones resolves to
    // its local copy through the root, whatever the order.
    const rootImports = denoJson.contents.imports ?? {}
    const ownImports = Object.entries(download.imports).filter(
      ([key, value]) => !isRootImport(key, value) && !(key in rootImports) && !cloning.includes(key)
    )

    // What goes to the root is recorded in the clone, so a later command
    // knows what this clone needs (`clone-record.ts`).
    const recorded = Object.entries(download.imports).filter(([key, value]) => isRootImport(key, value))
    const contents = {
      ...download.packageDenoJson,
      imports: Object.fromEntries(ownImports),
      [CLONE_RECORD_KEY]: toCloneRecord(Object.fromEntries(recorded))
    }

    const packageDenoJson = PackageDenoJson.create({ path: toClonePath('deno.json'), contents }, manager)
    await packageDenoJson.writeOrThrow()

    denoJson.addImport(this.toModuleName(), this.toModPath({ relative: true }))
    denoJson.addWorkspace(this.toPath({ relative: true }))

    return { moduleName: this.toModuleName(), version }
  }

  static fromName({ projectName, scopeName, packageName, version }: FromNameArgs): Generator {
    const generator = Generator.create({ projectName, scopeName, packageName, version })

    return generator
  }

  remove(project: Project) {
    const packageSource = project.rootDenoJson.contents.imports?.[this.toModuleName()]

    invariant(packageSource, 'Package source not found')

    project.rootDenoJson.removeGenerator(this)
  }

  toFullName() {
    return `jsr:${this.toModuleName()}@${this.version}`
  }

  toModuleName() {
    return `${this.scopeName}/${this.packageName}`
  }

  toPath({ relative }: PathOptions) {
    if (relative) {
      return `./${this.packageName}`
    }

    return join(toProjectPath(this.projectName), this.packageName)
  }

  toModPath({ relative }: PathOptions) {
    return `${this.toPath({ relative })}/mod.ts`
  }
}

const isSourceFile = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path)

/** The rule of `toGeneratorIds` in `root-deno-json.ts`, for one import name. */
const isGeneratorName = (name: string): boolean => parseModuleName(name).packageName.startsWith('gen-')

/**
 * Whether an import of a clone goes to the project's root `deno.json`: a
 * package pin that is not a generator (`isRootPackage` has the rule). The
 * clone keeps the rest: a generator is not in the stack until the command
 * adds it, and a path or a pin with a subpath has its meaning in the clone's
 * own `deno.json`.
 */
const isRootImport = (name: string, value: string): boolean => !isGeneratorName(name) && isRootPackage(name, value)

/** Whether source has the import name as a quoted specifier, alone or with a subpath. */
const hasSpecifier = (content: string, name: string): boolean =>
  ["'", '"', '`']
    .flatMap(quote => (name.endsWith('/') ? [`${quote}${name}`] : [`${quote}${name}${quote}`, `${quote}${name}/`]))
    .some(text => content.includes(text))

type ReadLocalImportsArgs = {
  denoJson: RootDenoJson
  /** Generator ids left out: the ones the command clones or replaces. */
  except: string[]
}

/**
 * The pins of each local generator that stays, from its own `deno.json`:
 * - its `imports`: a generator made by `skmtc create`, or a clone of an
 *   earlier CLI, which kept its package pins. Deno gives a workspace member
 *   its own entry before the root's, so such a pin is a version the project
 *   runs: `live`;
 * - its record (`clone-record.ts`): what a clone of this CLI needs.
 */
const readLocalImports = async ({ denoJson, except }: ReadLocalImportsArgs): Promise<GeneratorImports[]> => {
  const local = Object.entries(denoJson.contents.imports ?? {}).filter(
    ([name, value]) => isGeneratorName(name) && !except.includes(name) && toCorePin(value).type === 'local'
  )

  const read = await Promise.all(
    local.map(async ([generatorId, modulePath]) => {
      // The rule of the core check, which also takes an absolute path.
      const path = toLocalDenoJsonPath({ denoJson, modulePath })
      const parsed: unknown = await Deno.readTextFile(path).then(JSON.parse).catch(() => undefined)

      return [
        { generatorId, imports: toLiveImports(parsed), live: true },
        { generatorId, imports: toRecordedImports(parsed) }
      ]
    })
  )

  return read.flat()
}

/**
 * Clones several published generators with one core check. The generator
 * stack decides the project's core (#333): every version is downloaded and
 * its sources rewritten first, and the core pin is planned once for all of
 * them plus the generators that stay. The old copies of the generators
 * being cloned do not count, so one command moves a set of clones to a new
 * core together (#375). No file is written until all of that passes; then
 * the clones are written one at a time. A failed write leaves the ones
 * before it: `Project.cloneGenerators` puts every file back.
 */
export const cloneGenerators = async ({
  generators,
  denoJson,
  manager,
  force,
  planStack = named => reconcileCorePin({ denoJson, adding: named })
}: CloneGeneratorsArgs): Promise<CloneResult[]> => {
  // A folder counts as this generator's clone only when its deno.json names
  // it: the folder is `./<package>`, with no scope, so another generator
  // with the same package name can hold it.
  const existing = (
    await Promise.all(
      generators.map(async generator => {
        const folder = generator.toPath({ relative: false })
        if (!(await exists(folder, { isDirectory: true }))) return []

        const owner = await readPackageName(folder)
        if (owner !== generator.toModuleName()) {
          throw new FolderInUseError({
            generatorId: generator.toModuleName(),
            folder: generator.toPath({ relative: true }),
            owner
          })
        }
        return [generator]
      })
    )
  ).flat()

  if (existing.length > 0 && !force) {
    throw new AlreadyClonedError(
      existing.map(generator => ({
        generatorId: generator.toModuleName(),
        folder: generator.toPath({ relative: true })
      }))
    )
  }

  const downloads = await Promise.all(
    generators.map(async generator => ({ generator, download: await generator.download() }))
  )

  // One version of each package for the project. A conflict stops the
  // command here, before the stack is planned and before any file is written.
  // The pins that count are the ones of these downloads and of the local
  // generators that stay. The root's own pin does not: a clone that this
  // command replaces can be the one that wrote it.
  const cloningIds = generators.map(generator => generator.toModuleName())
  const toRootImports = ({ imports, ...rest }: GeneratorImports): GeneratorImports => ({
    ...rest,
    imports: Object.fromEntries(Object.entries(imports).filter(([key, value]) => isRootImport(key, value)))
  })
  const rootPlan = planRootImports({
    current: denoJson.contents.imports ?? {},
    cloning: downloads
      .map(({ generator, download }) => ({ generatorId: generator.toModuleName(), imports: download.imports }))
      .map(toRootImports),
    staying: (await readLocalImports({ denoJson, except: cloningIds })).map(toRootImports)
  })

  if (rootPlan.type === 'conflict') {
    throw new ImportConflictError(rootPlan.conflicts)
  }

  // --force replaces clones; it never skips this check, so a refused
  // command deletes no clone and writes no file.
  await planStack(
    downloads.map(({ generator, download }) => ({
      generatorId: generator.toModuleName(),
      version: download.version,
      range: download.range
    }))
  )

  // After the stack plan, which gives the root its generators and its core.
  Object.entries(rootPlan.imports).forEach(([key, value]) => denoJson.addImport(key, value))

  // One at a time, so a failed write leaves the clones before it complete.
  const cloning = generators.map(generator => generator.toModuleName())
  const results: CloneResult[] = []
  for (const { generator, download } of downloads) {
    const replace = existing.includes(generator)
    results.push(await generator.writeClone({ denoJson, manager, download, cloning, replace }))
  }

  return results
}

type FromNameArgs = {
  projectName: string
  scopeName: string
  packageName: string
  version: string
}
