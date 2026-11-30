import { RootDenoJson } from '@/lib/root-deno-json.ts'
import type { Manager } from '@/lib/manager.ts'
import { cloneGenerators, Generator } from '@/lib/generator.ts'
import invariant from 'tiny-invariant'
import { Jsr } from '@/lib/jsr.ts'
import { ClientJson } from '@/lib/client-json.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import type { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { SchemaFile } from '@/lib/schema-file.ts'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import { join } from '@std/path/join'
import { Manifest } from '@/lib/manifest.ts'
import type { Generator as GeneratorType } from '@/types/generator.ts'
import { toServer } from './to-server.ts'
import { writeWorker } from '@/lib/bundle-project.ts'
import { toBundleRecordPath } from '@/lib/bundle-inputs.ts'
import {
  type AddedForStack,
  type CompletedStack,
  completeStack,
  StackBuildError
} from '@/lib/complete-stack.ts'
import { findEnclosingWorkspace } from '@/lib/enclosing-workspace.ts'
import { FileBackup } from '@/lib/file-backup.ts'
import { CoreConflictError, readPublishedCoreRange } from '@/lib/stack-core.ts'
import { toBundleFsPath } from '@/lib/to-bundle-path.ts'
import { ensureServerDeps } from './ensure-server-deps.ts'
import { SKMTC_IGNORE_FILE, SKMTCIGNORE_TEMPLATE } from '@/lib/source-upload.ts'

type AddGeneratorArgs = {
  moduleName: string
  type: 'operation' | 'model'
  language?: 'typescript' | 'kotlin'
  username?: string
}

type CloneGeneratorsArgs<Built> = InstallGeneratorsArgs<Built> & {
  /** Replace generators that are already cloned. See `cloneGenerators` in `generator.ts`. */
  force?: boolean
}

export type CloneGeneratorResult = {
  /** Module name with scope, e.g. `@skmtc/gen-shadcn-form`. */
  moduleName: string
  /** Concrete JSR version that was downloaded, e.g. `0.0.55`. */
  version: string
}

type ConstructorArgs = {
  name: string
  rootDenoJson: RootDenoJson
  clientJson: ClientJson
  manifest: Manifest
  manager: Manager
  schemaFile: SchemaFile
}

type InstallGeneratorsArgs<Built> = {
  moduleNames: string[]
  /** Runs after the files are written. When it fails, they are put back. */
  build: () => Promise<Built>
}

export type InstallGeneratorsResult<Built> = CompletedStack & {
  /** What `build` returned. */
  built: Built
}

export type CloneGeneratorsResult<Built> = InstallGeneratorsResult<Built> & {
  cloned: CloneGeneratorResult[]
}

type WriteStackArgs<Built> = {
  /** The generators that the command names. */
  generators: Generator[]
  added: AddedForStack[]
  build: () => Promise<Built>
}

type RemoveGeneratorArgs = {
  moduleName: string
}

export type CreateProjectArgs = {
  name: string
  basePath: string
  generators: string[] | undefined
  skmtcRoot: SkmtcRoot
  availableGenerators: GeneratorType[]
}

export class Project {
  name: string
  rootDenoJson: RootDenoJson
  clientJson: ClientJson
  manifest: Manifest
  manager: Manager
  schemaFile: SchemaFile

  private constructor({
    name,
    rootDenoJson,
    clientJson,
    manifest,
    manager,
    schemaFile
  }: ConstructorArgs) {
    this.name = name
    this.rootDenoJson = rootDenoJson
    this.clientJson = clientJson
    this.manifest = manifest
    this.manager = manager
    this.schemaFile = schemaFile
  }

  isRemote() {
    return false
  }

  toPath() {
    return toProjectPath(this.name)
  }

  static async create({
    name,
    basePath,
    generators,
    skmtcRoot,
    availableGenerators = []
  }: CreateProjectArgs) {
    const project = new Project({
      name,
      rootDenoJson: RootDenoJson.create(name),
      clientJson: ClientJson.create({
        path: ClientJson.toPath({ projectPath: toProjectPath(name) }),
        basePath
      }),
      manifest: await Manifest.open(name),
      manager: skmtcRoot.manager,
      schemaFile: SchemaFile.create()
    })

    const generatorIdSet = getDependencyIds({
      checkedIds: new Set(),
      options: availableGenerators,
      generatorIds: new Set(generators)
    })

    // One call, so a generator in the list is never added to `settings.skip`
    // because another one in the list needs it.
    const { added, stillSkipped }: CompletedStack =
      generatorIdSet.size === 0
        ? { added: [], stillSkipped: [] }
        : await project.installGenerators({
            moduleNames: Array.from(generatorIdSet, generatorId => `jsr:${generatorId}`),
            build: () => Promise.resolve()
          })

    await project.clientJson.write()

    await project.rootDenoJson.write()

    // Seed a default `.skmtcignore` so new stacks get the gitignore-style
    // upload filter (and a documented place to extend it) from day one.
    await Deno.writeTextFile(join(toProjectPath(name), SKMTC_IGNORE_FILE), SKMTCIGNORE_TEMPLATE)

    skmtcRoot.projects.push(project)

    return { project, added, stillSkipped }
  }

  /**
   * Clones published generators into the project, and adds each generator
   * that the stack then needs as an installed package
   * ({@link completeStack}). One core check is for all of them, so a command
   * that moves several clones to a new core works in one step. The whole
   * list is known before the first write, and a command that fails after
   * that puts every file and clone folder back.
   */
  async cloneGenerators<Built>({
    moduleNames,
    force,
    build
  }: CloneGeneratorsArgs<Built>): Promise<CloneGeneratorsResult<Built>> {
    return await this.#changeStack(async backup => {
      const generators = await Promise.all(
        moduleNames.map(moduleName => this.#toGenerator(moduleName))
      )
      const added: AddedForStack[] = []

      const cloned = await cloneGenerators({
        generators,
        denoJson: this.rootDenoJson,
        manager: this.manager,
        force,
        planStack: async named => {
          const plan = await completeStack({
            denoJson: this.rootDenoJson,
            named,
            replacedFolders: generators.map(generator => generator.toPath({ relative: true }))
          })
          added.push(...plan.added)

          await backup.save([
            ...(await this.#toStackPaths()),
            ...generators.map(generator => generator.toPath({ relative: false }))
          ])
          this.rootDenoJson.contents = plan.denoJson.contents
        }
      })

      return { cloned, ...(await this.#writeStack({ generators, added, build })) }
    })
  }

  /**
   * Generate the `server.ts` entry that wraps the project's installed
   * generators in `createServer({ toGeneratorConfigMap })` from
   * `@skmtc/server` — the local counterpart of the entry the hub
   * synthesizes when deploying a stored version as a Deno Deploy app.
   * (The compile-to-`server.js` step is retired: deploy uploads source
   * only.)
   */
  async createServer() {
    const mod = toServer(this.toGeneratorIds())

    const path = this.toPath()

    const modPath = join(path, 'server.ts')

    await Deno.mkdir(path, { recursive: true })

    await Deno.writeTextFile(modPath, mod)

    // Pin `@skmtc/server` and `@skmtc/core` so the emitted entry's bare
    // specifiers resolve to ONE core version through the import map.
    // Parallels the `ensureWorkerDeps` step in `createWorker`.
    if (ensureServerDeps(this.rootDenoJson)) {
      await this.rootDenoJson.write()
    }

    return modPath
  }

  async createWorker() {
    return await writeWorker({ projectPath: this.toPath(), rootDenoJson: this.rootDenoJson })
  }

  /**
   * Adds published generators to the project, and each generator that the
   * stack then needs ({@link completeStack}), which it also puts in
   * `settings.skip`. The generator stack decides the project's core (#333):
   * the core ranges of all of them and of the generators that stay are
   * checked together, and the core pin moves to one version that satisfies
   * them all. When none does, this throws `CoreConflictError`. So a command
   * that moves several generators to a new core works in one step. The whole
   * list is known before the first write, and a command that fails after
   * that puts every file back.
   */
  async installGenerators<Built>({
    moduleNames,
    build
  }: InstallGeneratorsArgs<Built>): Promise<InstallGeneratorsResult<Built>> {
    return await this.#changeStack(async backup => {
      const generators = await Promise.all(
        moduleNames.map(moduleName => this.#toGenerator(moduleName))
      )
      const named = await Promise.all(
        generators.map(async generator => ({
          generatorId: generator.toModuleName(),
          version: generator.version,
          range: await readPublishedCoreRange(generator.toFullName())
        }))
      )
      const { denoJson, added } = await completeStack({ denoJson: this.rootDenoJson, named })

      await backup.save(await this.#toStackPaths())
      this.rootDenoJson.contents = denoJson.contents

      return await this.#writeStack({ generators, added, build })
    })
  }

  /** A published generator, at the newest version when `moduleName` has none. */
  async #toGenerator(moduleName: string): Promise<Generator> {
    const { scopeName, packageName, version } = parseModuleName(moduleName)

    invariant(scopeName, 'Scope name is required')

    return Generator.fromName({
      projectName: this.name,
      scopeName,
      packageName,
      version: version ?? (await Jsr.getLatestMeta({ scopeName, packageName })).latest
    })
  }

  /** The files that a change of the stack and the build after it can write. */
  async #toStackPaths(): Promise<string[]> {
    const projectPath = this.toPath()
    const workspace = await findEnclosingWorkspace({
      projectPath,
      contents: this.rootDenoJson.contents
    })

    return [
      RootDenoJson.toPath(this.name),
      join(projectPath, 'deno.lock'),
      ...(workspace === undefined ? [] : [workspace.lockPath]),
      join(projectPath, 'worker.ts'),
      toBundleFsPath(projectPath),
      toBundleRecordPath(projectPath),
      this.clientJson.path
    ]
  }

  /**
   * Runs a change of the stack. When it fails, the files in the backup and
   * what this project and the manager hold in memory are as they were. The
   * manager must not write after a failure: that would undo the restore.
   */
  async #changeStack<Result>(
    change: (backup: FileBackup) => Promise<Result>
  ): Promise<Result> {
    const backup = new FileBackup()
    const denoJsonContents = this.rootDenoJson.contents
    const undoClientJson = this.clientJson.toUndo()
    const cleanupActions = [...this.manager.cleanupActions]

    try {
      return await change(backup)
    } catch (error) {
      this.rootDenoJson.contents = denoJsonContents
      undoClientJson()
      this.manager.cleanupActions = cleanupActions
      await backup.restore(error)

      throw error instanceof StackBuildError ? error.toRestored() : error
    } finally {
      await backup.dispose()
    }
  }

  /** Writes the planned stack, then builds it. */
  async #writeStack<Built>({
    generators,
    added,
    build
  }: WriteStackArgs<Built>): Promise<InstallGeneratorsResult<Built>> {
    await this.rootDenoJson.writeOrThrow()

    if (added.length > 0) {
      await this.clientJson.addSkipped(added.map(({ moduleName }) => moduleName))
    }

    // The build reads what the manager writes, such as the deno.json of a clone.
    await this.manager.cleanup()

    return {
      added,
      stillSkipped: generators
        .map(generator => generator.toModuleName())
        .filter(generatorId => this.clientJson.isSkipped(generatorId)),
      built: await build().catch(error => {
        throw new StackBuildError(error)
      })
    }
  }

  toManifestPath() {
    return join(this.toPath(), '.settings', 'manifest.json')
  }

  async rename(newName: string) {
    try {
      await Deno.rename(this.toPath(), toProjectPath(newName))

      this.name = newName

      this.clientJson.path = ClientJson.toPath({
        projectPath: toProjectPath(newName)
      })
      this.rootDenoJson.projectName = newName
    } catch (error) {
      console.error(error)

      // Sentry.captureException(error)

      // await Sentry.flush()
    } finally {
      await this.manager.cleanup()
    }
  }

  async removeGenerator({ moduleName }: RemoveGeneratorArgs) {
    try {
      const { scopeName, packageName, version } = parseModuleName(moduleName)

      invariant(scopeName, 'Scope name is required')

      const generator = Generator.fromName({
        projectName: this.name,
        scopeName,
        packageName,
        version: version ?? ''
      })

      generator.remove(this)
    } catch (error) {
      console.error(error)

      // Sentry.captureException(error)

      // await Sentry.flush()
    } finally {
      await this.manager.cleanup()
    }
  }

  toGeneratorIds() {
    return this.rootDenoJson.toGeneratorIds()
  }

  async addGenerator({ moduleName, type, language, username }: AddGeneratorArgs) {
    try {
      const { scopeName, packageName, version } = parseModuleName(moduleName)

      const generator = Generator.fromName({
        projectName: this.name,
        scopeName: scopeName ?? (username ? `@${username}` : undefined) ?? 'jsr-user',
        packageName,
        version: version ?? '0.0.1'
      })

      await generator.add({ project: this, generatorType: type, language })
    } catch (error) {
      // The command reports this one itself, and must not say that it added
      // the generator: no file was written.
      if (error instanceof CoreConflictError) {
        throw error
      }

      console.error(error)

      // Sentry.captureException(error)

      // await Sentry.flush()
    } finally {
      await this.manager.cleanup()
    }
  }

  static async open(name: string, manager: Manager) {
    const rootDenoJson = await RootDenoJson.open(name, manager)

    const clientJson = await ClientJson.open({
      path: ClientJson.toPath({ projectPath: toProjectPath(name) }),
      manager
    })

    const manifest = await Manifest.open(name)

    const schemaFile = await SchemaFile.openFromProject(name, clientJson.contents?.source)

    return new Project({
      name,
      rootDenoJson,
      clientJson,
      manifest,
      manager,
      schemaFile
    })
  }
}

type GetDependencyIdsArgs = {
  checkedIds: Set<string>
  options: GeneratorType[] | undefined
  generatorIds: Set<string>
}

export const getDependencyIds = ({
  checkedIds,
  options = [],
  generatorIds
}: GetDependencyIdsArgs): Set<string> => {
  let count = 0

  for (const option of options) {
    const generatorId = `@${option.scope}/${option.packageName}`
    // Skip if already checked
    if (checkedIds.has(generatorId)) {
      continue
    }

    // Skip if not in TODO list
    if (!generatorIds.has(generatorId)) {
      continue
    }

    // Add to checked ids
    checkedIds.add(generatorId)

    const sizeBefore = generatorIds.size

    option.dependencies.forEach(id => generatorIds.add(id))

    const sizeAfter = generatorIds.size

    // If new items were added, increment count
    if (sizeAfter > sizeBefore) {
      count++
    }
  }

  // If loop had no new additions, return the set
  return count === 0 ? generatorIds : getDependencyIds({ checkedIds, options, generatorIds })
}

export type ProjectKey = `@${string}/${string}`
