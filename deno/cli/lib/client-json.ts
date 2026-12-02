import { exists } from '@std/fs/exists'
import { basename } from '@std/path/basename'
import { dirname } from '@std/path/dirname'
import { type SkmtcClientConfig, skmtcClientConfig } from '@skmtc/core/Settings'
import type { Manager } from '@/lib/manager.ts'
import { ConfigValidationError, parseOrExplain } from '@/lib/parse-or-explain.ts'
import { writeFileOrThrow, writeFileSafeDir } from '@/lib/file.ts'
import type { ProjectKey } from '@/lib/project.ts'
import { validateBasePath } from '@/lib/validate-base-path.ts'
import { toConfigOverlays, withConfigOverlays } from '@/lib/config-overlays.ts'
import {
  reportConfigDeprecations,
  toConfigFileText,
  toConfigLocation,
  toConfigWithSkipped
} from '@/lib/project-config.ts'

type CreateArgs = {
  path: string
  basePath: string
}

type ConstructorArgs = {
  path: string
  contents: SkmtcClientConfig | null
}

type OpenArgs = {
  path: string
  manager: Manager
}

type ToPathArgs = {
  projectPath: string | ProjectKey
}

/**
 * A project's config file: `.settings/skmtc.config.json`, or the
 * deprecated `.settings/client.json` of a project not yet migrated. It is
 * written back to the file it was read from.
 */
export class ClientJson {
  contents: SkmtcClientConfig | null
  /**
   * `overlays` of the file: the OpenAPI Overlay documents to apply to
   * `source`. Beside `contents`, because the schema of `contents` does not
   * have the key (see `config-overlays.ts`). `write` puts it back.
   */
  overlays: string[] | undefined
  path: string
  /**
   * The contents as last read from the file, serialized. A command that only
   * reads the config leaves the file as it is, with its old names.
   */
  #readContents: string | undefined

  private constructor({ path, contents }: ConstructorArgs) {
    this.path = path
    this.contents = contents
  }

  /** The config file of the project at `projectPath`: see `toConfigLocation`. */
  static toPath({ projectPath }: ToPathArgs): string {
    return toConfigLocation(projectPath).path
  }

  async refresh() {
    try {
      const contents = await Deno.readTextFile(this.path)
      const json: unknown = JSON.parse(contents)
      const context = `${basename(this.path)} at ${this.path}`

      const parsed = parseOrExplain(skmtcClientConfig, json, context)

      this.contents = parsed
      this.overlays = toConfigOverlays(json, context)
      this.#readContents = JSON.stringify(parsed)
    } catch (error) {
      // A file that is missing or mid-write keeps the previous contents; a
      // file that parsed but fails the schema is a real error to surface.
      if (error instanceof ConfigValidationError) {
        throw error
      }
    }
  }

  updateContents(contents: Partial<SkmtcClientConfig>) {
    this.contents = { settings: {}, ...this.contents, ...contents }
  }

  static async open({ path, manager }: OpenArgs): Promise<ClientJson> {
    const hasClientJson = await exists(path, { isFile: true })

    if (!hasClientJson) {
      return new ClientJson({ path, contents: null })
    }

    const contents = await Deno.readTextFile(path)
    const json: unknown = JSON.parse(contents)

    const parsed = parseOrExplain(skmtcClientConfig, json, `${basename(path)} at ${path}`)

    // `path` is `<project>/.settings/<file>`.
    const projectPath = dirname(dirname(path))
    reportConfigDeprecations({ projectPath, location: toConfigLocation(projectPath), config: json })

    const clientJson = new ClientJson({ path, contents: parsed })
    clientJson.overlays = toConfigOverlays(json, `${basename(path)} at ${path}`)
    clientJson.#readContents = JSON.stringify(parsed)

    manager.cleanupActions.push(async () => await clientJson.writeIfChanged())

    return clientJson
  }

  /** Whether `settings.skip` names the whole generator. */
  isSkipped(generatorId: string): boolean {
    return this.contents?.settings.skip?.includes(generatorId) ?? false
  }

  /**
   * Adds each generator to `settings.skip` and writes the file.
   *
   * It adds them to the JSON in the file, not to `contents`. `contents` came
   * through the settings schema, which reads the `[]` in an entry for a model
   * as `{}`. To write that back would change the user's other entries.
   */
  async addSkipped(generatorIds: string[]) {
    const hasUnsavedContents = JSON.stringify(this.contents) !== this.#readContents
    const config: unknown = (await exists(this.path, { isFile: true }))
      ? JSON.parse(await Deno.readTextFile(this.path))
      : this.contents

    // Not `writeFileSafeDir`, which only logs a failure. The command must
    // not say that it skips a generator when it does not.
    await writeFileOrThrow(
      this.path,
      toConfigFileText(toConfigWithSkipped(config, generatorIds))
    )

    const settings = this.contents?.settings ?? {}
    const added = generatorIds.filter(id => !this.isSkipped(id))
    this.updateContents({ settings: { ...settings, skip: [...(settings.skip ?? []), ...added] } })

    if (!hasUnsavedContents) {
      this.#readContents = JSON.stringify(this.contents)
    }
  }

  /** Returns a function that undoes later changes to the config in memory. */
  toUndo(): () => void {
    const contents = this.contents
    const readContents = this.#readContents

    return () => {
      this.contents = contents
      this.#readContents = readContents
    }
  }

  /** Writes the config when the command changed it since it was read. */
  async writeIfChanged() {
    if (JSON.stringify(this.contents) !== this.#readContents) {
      await this.write()
    }
  }

  /** Writes the config to the file it was read from, with its settings keys as they are (see `toConfigFileText`). */
  async write() {
    await writeFileSafeDir(
      this.path,
      toConfigFileText(withConfigOverlays(this.contents, this.overlays))
    )
    this.#readContents = JSON.stringify(this.contents)
  }

  static create({ path, basePath }: CreateArgs) {
    return new ClientJson({
      path,
      contents: { settings: { basePath: validateBasePath(basePath) } }
    })
  }
}
