import { basename } from '@std/path/basename'
import chokidar from 'chokidar'
import { type BundleProject, openBundleProject } from '@/lib/bundle-project.ts'
import { createBundle } from '@/lib/create-bundle.ts'
import { generateLocal } from '@/lib/generate-local.ts'
import { Manager } from '@/lib/manager.ts'
import { STACK_CONFIG_PREFIX } from '@/lib/stack-config-name.ts'
import { toClientJsonContents } from '@/lib/to-client-json-contents.ts'
import { toGenerateLocalArgs } from '@/lib/to-generate-local-args.ts'
import { toProjectPath } from '@/lib/to-project-path.ts'
import { toLocalWatchPaths, toRunOverlays } from '@/lib/to-schema-contents.ts'

/** What `skmtc generate --watch` takes from the command line. */
export type GenerateWatchArgs = {
  projectName: string
  /** The `<schema>` argument. Without it, the run uses `source` of the project config. */
  schemaSourceString: string | undefined
  /** The `--overlay` flags. When there is one, it is used and `overlays` of the config is not. */
  overlays: string[] | undefined
  /** `--anchors` or `--no-anchors`, or `undefined` to use the config. */
  anchorsFlag: boolean | undefined
  /** `true` from `--count-tokens`. */
  countTokens: boolean | undefined
}

const REBUILD_DEBOUNCE_MS = 250
const COALESCE_TAIL_MS = 50

const log = (message: string): void => {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`)
}

/** A path whose change starts no run: what a run itself writes, and what it does not read. */
export const shouldIgnore = (path: string): boolean =>
  basename(path).startsWith(STACK_CONFIG_PREFIX) ||
  path.includes('/.settings/') ||
  path.endsWith('/bundle.js') ||
  path.endsWith('/worker.ts') ||
  path.includes('/node_modules/') ||
  path.includes('/.git/')

type ToWatchPathsArgs = Pick<GenerateWatchArgs, 'projectName' | 'overlays'> & {
  schemaSource: string
}

/**
 * What a watch run watches: the project folder, and the schema and each
 * overlay when it is a local file. An overlay can be outside the project
 * folder, and so can the schema.
 */
export const toWatchPaths = ({ projectName, schemaSource, overlays }: ToWatchPathsArgs): string[] => {
  const projectPath = toProjectPath(projectName)
  const config = toClientJsonContents(projectPath)

  return [
    projectPath,
    ...toLocalWatchPaths([
      schemaSource,
      ...toRunOverlays({ flags: overlays, config: config?.overlays })
    ])
  ]
}

type WatchRunArgs = GenerateWatchArgs & {
  project: BundleProject
}

/**
 * The runs of one `skmtc generate --watch`. One run at a time: a change that
 * comes in during a run starts one more run after it, and not one for each
 * change.
 */
class WatchRun {
  #args: WatchRunArgs
  #running = false
  #queued = false
  #debounce: ReturnType<typeof setTimeout> | undefined

  constructor(args: WatchRunArgs) {
    this.#args = args
  }

  /** Starts a run a short time after the last change of a group of changes. */
  onChange(path: string): void {
    log(`changed: ${path}`)
    clearTimeout(this.#debounce)
    this.#debounce = setTimeout(() => void this.run({ reuse: false }), REBUILD_DEBOUNCE_MS)
  }

  /**
   * One run: build the bundle, then generate. Only the first run may reuse the
   * bundle on disk; a run after a change always builds. A run that fails
   * prints its error and the watch goes on.
   */
  async run({ reuse }: { reuse: boolean }): Promise<void> {
    if (this.#running) {
      this.#queued = true
      return
    }

    this.#running = true

    try {
      await this.#generate(reuse)
    } catch (error) {
      log(`error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.#running = false

      if (this.#queued) {
        this.#queued = false
        setTimeout(() => void this.run({ reuse: false }), COALESCE_TAIL_MS)
      }
    }
  }

  async #generate(reuse: boolean): Promise<void> {
    const { project, projectName, schemaSourceString, overlays, anchorsFlag, countTokens } =
      this.#args

    // Read again for each run: the config and the schema can change between runs.
    const generateLocalArgs = await toGenerateLocalArgs({ projectName, schemaSourceString, overlays })

    if (!generateLocalArgs) {
      throw new Error(
        'No schema source. Pass <schema> as an argument or set "source" in skmtc.config.json.'
      )
    }

    // A project with `serverUrl` generates on its stack server and builds nothing.
    const bundlePath = generateLocalArgs.stackUrl ? undefined : await this.#bundle(project, reuse)

    const generateStart = performance.now()
    const { stats } = await generateLocal({
      ...generateLocalArgs,
      bundlePath,
      anchorsFlag,
      countTokens
    })
    const generateMs = Math.round(performance.now() - generateStart)
    const errorSuffix = stats.errors.length ? ` · ${stats.errors.length} errors` : ''

    log(`generated ${stats.files} files in ${generateMs}ms${errorSuffix}`)
  }

  async #bundle(project: BundleProject, reuse: boolean): Promise<string> {
    const bundleStart = performance.now()

    log('bundling…')

    const bundlePath = await createBundle({ project, reuse })

    log(`bundled in ${Math.round(performance.now() - bundleStart)}ms · generating…`)

    return bundlePath
  }
}

/**
 * `skmtc generate <project> --watch`: generate once, then again after each
 * change to the project folder, the schema file or an overlay file. It ends
 * on Ctrl-C. `schemaSource` is the `<schema>` argument, or `source` of the
 * project config.
 */
export const generateWatch = async ({
  schemaSource,
  ...args
}: GenerateWatchArgs & { schemaSource: string }): Promise<never> => {
  const project = await openBundleProject(args.projectName, new Manager())
  const watchRun = new WatchRun({ ...args, project })

  await watchRun.run({ reuse: true })

  const watchPaths = toWatchPaths({
    projectName: args.projectName,
    schemaSource,
    overlays: args.overlays
  })

  watchPaths.forEach(path => log(`watching ${path}`))

  const watcher = chokidar.watch(watchPaths, {
    ignored: shouldIgnore,
    ignoreInitial: true,
    persistent: true
  })

  watcher.on('add', path => watchRun.onChange(path))
  watcher.on('change', path => watchRun.onChange(path))
  watcher.on('unlink', path => watchRun.onChange(path))

  Deno.addSignalListener('SIGINT', () => {
    log('shutting down…')
    void watcher.close().then(() => Deno.exit(0))
  })

  return await new Promise<never>(() => {})
}
