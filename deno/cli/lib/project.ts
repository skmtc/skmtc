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
import { CoreConflictError, readPublishedCoreRange, reconcileCorePin } from '@/lib/stack-core.ts'
import { ensureServerDeps } from './ensure-server-deps.ts'
import { SKMTC_IGNORE_FILE, SKMTCIGNORE_TEMPLATE } from '@/lib/source-upload.ts'

type AddGeneratorArgs = {
  moduleName: string
  type: 'operation' | 'model'
  language?: 'typescript' | 'kotlin'
  username?: string
}

type CloneGeneratorsArgs = {
  moduleNames: string[]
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

type InstallGeneratorArgs = {
  moduleName: string
}

type InstallGeneratorsArgs = {
  moduleNames: string[]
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

    for (const generatorId of generatorIdSet) {
      await project.installGenerator({ moduleName: `jsr:${generatorId}` })
    }

    await project.clientJson.write()

    await project.rootDenoJson.write()

    // Seed a default `.skmtcignore` so new stacks get the gitignore-style
    // upload filter (and a documented place to extend it) from day one.
    await Deno.writeTextFile(join(toProjectPath(name), SKMTC_IGNORE_FILE), SKMTCIGNORE_TEMPLATE)

    skmtcRoot.projects.push(project)

    return project
  }

  /**
   * Clones published generators into the project with one core check for
   * all of them (`cloneGenerators`), so a command that moves several clones
   * to a new core works in one step. A refused core check writes nothing.
   * The manager's cleanup in `finally` saves the root `deno.json` even when
   * a later clone fails, so the clones written before it are recorded.
   */
  async cloneGenerators({
    moduleNames,
    force
  }: CloneGeneratorsArgs): Promise<CloneGeneratorResult[]> {
    try {
      const generators = await Promise.all(
        moduleNames.map(async moduleName => {
          const { scopeName, packageName, version } = parseModuleName(moduleName)

          invariant(scopeName, 'Scope name is required')

          return Generator.fromName({
            projectName: this.name,
            scopeName,
            packageName,
            version: version ?? (await Jsr.getLatestMeta({ scopeName, packageName })).latest
          })
        })
      )

      const results = await cloneGenerators({
        generators,
        denoJson: this.rootDenoJson,
        manager: this.manager,
        force
      })

      await this.rootDenoJson.write()

      return results
    } finally {
      await this.manager.cleanup()
    }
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

  async installGenerator({ moduleName }: InstallGeneratorArgs) {
    const [generator] = await this.installGenerators({ moduleNames: [moduleName] })
    return generator
  }

  /**
   * Adds published generators to the project. The generator stack decides
   * the project's core (#333): every generator's core range is read first,
   * together with the ranges of the generators that stay, and the core pin
   * moves to one version that satisfies them all. When none does, this
   * throws `CoreConflictError` before deno.json changes, so a command that
   * moves several generators to a new core works in one step and a failed
   * one writes nothing.
   */
  async installGenerators({ moduleNames }: InstallGeneratorsArgs) {
    try {
      const generators = await Promise.all(
        moduleNames.map(async moduleName => {
          const { scopeName, packageName, version } = parseModuleName(moduleName)

          invariant(scopeName, 'Scope name is required')

          const resolvedVersion = version ?? (await Jsr.getLatestMeta({ scopeName, packageName })).latest

          const generator = Generator.fromName({
            projectName: this.name,
            scopeName,
            packageName,
            version: resolvedVersion
          })

          return { generator, range: await readPublishedCoreRange(generator.toFullName()) }
        })
      )

      await reconcileCorePin({
        denoJson: this.rootDenoJson,
        adding: generators.map(({ generator, range }) => ({ generatorId: generator.toModuleName(), range }))
      })

      generators.forEach(({ generator }) => generator.install({ denoJson: this.rootDenoJson }))

      await this.rootDenoJson.write()

      return generators.map(({ generator }) => generator)
    } catch (error) {
      // A core conflict is reported by the command, as a recipe; logging it
      // here too would print it twice.
      if (!(error instanceof CoreConflictError)) {
        console.error(error)
      }

      throw error
    } finally {
      await this.manager.cleanup()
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
