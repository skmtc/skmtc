import { existsSync } from '@std/fs/exists'
import { join } from '@std/path/join'
import { writeFileOrThrow, writeFileSafeDir } from '@/lib/file.ts'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'
import { rootDenoJson, type RootDenoJson as RootDenoJsonType } from '@skmtc/core/DenoJson'
import { parseModuleName } from '@skmtc/core/parseModuleName'
import type { Generator } from '@/lib/generator.ts'
import type { Manager } from '@/lib/manager.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import invariant from 'tiny-invariant'

type ConstructorArgs = {
  projectName: string
  contents: RootDenoJsonType
}

export class RootDenoJson {
  projectName: string
  contents: RootDenoJsonType

  private constructor({ projectName, contents }: ConstructorArgs) {
    this.projectName = projectName
    this.contents = contents
  }

  static toPath(projectName: string) {
    const projectPath = toProjectPath(projectName)

    return join(projectPath, 'deno.json')
  }

  static exists(projectName: string): boolean {
    const denoJsonPath = RootDenoJson.toPath(projectName)

    return existsSync(denoJsonPath)
  }

  static create(projectName: string) {
    return new RootDenoJson({ projectName, contents: {} })
  }

  /** A copy to plan changes in. The manager does not write it. */
  toCopy(): RootDenoJson {
    return new RootDenoJson({ projectName: this.projectName, contents: this.contents })
  }

  toGeneratorIds() {
    return toGeneratorIds(this.contents.imports)
  }

  static async open(projectName: string, manager: Manager): Promise<RootDenoJson> {
    const hasDenoJson = RootDenoJson.exists(projectName)

    if (!hasDenoJson) {
      return new RootDenoJson({ projectName, contents: {} })
    }

    const path = RootDenoJson.toPath(projectName)

    const contents = await Deno.readTextFile(path)

    const parsed = parseOrExplain(rootDenoJson, JSON.parse(contents), `deno.json at ${path}`)
    const denoJson = new RootDenoJson({ projectName, contents: parsed })

    manager.cleanupActions.push(async () => await denoJson.write())

    return denoJson
  }

  static isLocalModule(packageName: string) {
    const { scheme } = parseModuleName(packageName)

    return !scheme
  }

  removeGenerator(generator: Generator) {
    const moduleName = generator.toModuleName()

    const packageSource = this.contents.imports?.[moduleName]

    invariant(packageSource, 'Package source not found')

    const isLocal = RootDenoJson.isLocalModule(packageSource)

    if (isLocal) {
      Deno.removeSync(join(toProjectPath(this.projectName), generator.packageName), {
        recursive: true
      })
    }

    this.removeImport(moduleName)

    if (isLocal && this.contents.workspace) {
      const generatorPath = generator.toPath({ relative: true })

      this.contents.workspace = this.contents.workspace.filter(path => path !== generatorPath)
    }
  }

  addImport(key: string, value: string) {
    this.contents = {
      ...this.contents,
      imports: { ...this.contents.imports, [key]: value }
    }
  }

  removeImport(key: string) {
    if (this.contents.imports === undefined || !(key in this.contents.imports)) {
      return
    }

    this.contents = {
      ...this.contents,
      imports: Object.fromEntries(
        Object.entries(this.contents.imports).filter(([name]) => name !== key)
      )
    }
  }

  addWorkspace(path: string) {
    const workspace = this.contents.workspace ?? []

    // A replaced clone keeps its folder: listing it twice breaks the workspace.
    if (workspace.includes(path)) return

    this.contents = { ...this.contents, workspace: [...workspace, path] }
  }

  /**
   * Logs a failure: the manager writes every project's file this way, also
   * for a command that changes none. Use {@link writeOrThrow} when the
   * command must fail with it.
   */
  async write() {
    await writeFileSafeDir(RootDenoJson.toPath(this.projectName), this.#toText())
  }

  async writeOrThrow() {
    await writeFileOrThrow(RootDenoJson.toPath(this.projectName), this.#toText())
  }

  #toText() {
    return JSON.stringify(this.contents, null, 2)
  }
}

/** The generator ids among a project's `deno.json#imports` keys. */
export const toGeneratorIds = (imports: Record<string, string> | undefined): string[] =>
  Object.keys(imports ?? {}).filter(item => parseModuleName(item).packageName.startsWith('gen-'))
