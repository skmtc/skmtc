import { basename } from '@std/path/basename'
import { join } from '@std/path/join'
import chokidar from 'chokidar'
import { openBundleProject } from '@/lib/bundle-project.ts'
import { createBundle } from '@/lib/create-bundle.ts'
import { generateLocal } from '@/lib/generate-local.ts'
import { syncRunConfigSchema, toConfigSchemaLine } from '@/lib/config-schema.ts'
import { Manager } from '@/lib/manager.ts'
import { STACK_CONFIG_PREFIX } from '@/lib/stack-config-name.ts'
import { toClientJsonContents } from '@/lib/to-client-json-contents.ts'
import { toGenerateLocalArgs } from '@/lib/to-generate-local-args.ts'
import { toGenerateMessageString } from '@/lib/to-generate-message-string.ts'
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

/**
 * The path with `/` between its parts, as the checks below read it. On
 * Windows the watcher gives paths with `\`, which no check with `/` matched.
 */
const toSlashPath = (path: string): string => path.replaceAll('\\', '/')

/**
 * A path whose change starts no run: what a run itself writes, and what it
 * does not read. `deno.lock` is here because the build can write it.
 */
export const shouldIgnore = (path: string): boolean => {
  const slashPath = toSlashPath(path)

  return (
    basename(slashPath).startsWith(STACK_CONFIG_PREFIX) ||
    slashPath.includes('/.settings/') ||
    slashPath.endsWith('/bundle.js') ||
    slashPath.endsWith('/worker.ts') ||
    slashPath.endsWith('/deno.lock') ||
    slashPath.includes('/node_modules/') ||
    slashPath.includes('/.git/')
  )
}

/** The anchors folder that `generateLocal` writes when the config names none. */
const DEFAULT_ANCHORS_OUT = '.maps'

/**
 * The folder of the anchor sidecars of the project. With anchors on, each run
 * deletes it and writes it again, and by default it is in the project folder.
 */
export const toAnchorsPath = (projectName: string): string => {
  const projectPath = toProjectPath(projectName)
  const out = toClientJsonContents(projectPath)?.settings?.anchors?.out

  return join(projectPath, out ?? DEFAULT_ANCHORS_OUT)
}

/**
 * {@link shouldIgnore}, and the anchors folder with all that is in it. A
 * change there that started a run would start the next one, with no end.
 */
export const toShouldIgnore = (anchorsPath: string) => {
  const anchorsSlashPath = toSlashPath(anchorsPath)

  return (path: string): boolean => {
    const slashPath = toSlashPath(path)

    return (
      shouldIgnore(path) ||
      slashPath === anchorsSlashPath ||
      slashPath.startsWith(`${anchorsSlashPath}/`)
    )
  }
}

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

/**
 * The runs of one `skmtc generate --watch`. One run at a time: a change that
 * comes in during a run starts one more run after it, and not one for each
 * change.
 */
class WatchRun {
  #args: GenerateWatchArgs
  #running = false
  #queued = false
  #debounce: ReturnType<typeof setTimeout> | undefined

  constructor(args: GenerateWatchArgs) {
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
    const { projectName, schemaSourceString, overlays, anchorsFlag, countTokens } = this.#args

    // Read again for each run: the config and the schema can change between runs.
    const generateLocalArgs = await toGenerateLocalArgs({ projectName, schemaSourceString, overlays })

    if (!generateLocalArgs) {
      throw new Error(
        'No schema source. Pass <schema> as an argument or set "source" in skmtc.config.json.'
      )
    }

    // A project with `serverUrl` generates on its stack server and builds nothing.
    const bundlePath = generateLocalArgs.stackUrl ? undefined : await this.#bundle(reuse)

    const { stats, parseIssues, enrichmentWarnings } = await generateLocal({
      ...generateLocalArgs,
      bundlePath,
      anchorsFlag,
      countTokens
    })

    const configSchema = await syncRunConfigSchema({ ...generateLocalArgs, bundlePath })
    const configSchemaLine = configSchema && toConfigSchemaLine(configSchema)

    if (configSchemaLine) {
      log(configSchemaLine)
    }

    // The summary of a single run: a run that failed in the worker has its
    // cause in `parseIssues`, and no other line shows it.
    log(
      toGenerateMessageString({
        stats,
        parseIssues,
        enrichmentWarnings,
        basePath: generateLocalArgs.clientSettings?.basePath
      })
    )
  }

  async #bundle(reuse: boolean): Promise<string> {
    const bundleStart = performance.now()

    log('bundling…')

    // Opened for each build: `worker.ts` is written from the generators that
    // the project `deno.json` lists now, and not from those it had at the start.
    const project = await openBundleProject(this.#args.projectName, new Manager())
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
  const watchRun = new WatchRun(args)
  const closers: Array<() => Promise<void>> = []

  // Before the first run, which can take seconds: Ctrl-C then exits 0 too.
  Deno.addSignalListener('SIGINT', () => {
    log('shutting down…')
    void Promise.all(closers.map(close => close())).then(() => Deno.exit(0))
  })

  await watchRun.run({ reuse: true })

  const watchPaths = toWatchPaths({
    projectName: args.projectName,
    schemaSource,
    overlays: args.overlays
  })

  const watcher = chokidar.watch(watchPaths, {
    ignored: toShouldIgnore(toAnchorsPath(args.projectName)),
    ignoreInitial: true,
    persistent: true
  })

  closers.push(() => watcher.close())

  watcher.on('add', path => watchRun.onChange(path))
  watcher.on('change', path => watchRun.onChange(path))
  watcher.on('unlink', path => watchRun.onChange(path))
  // An `error` event with no listener is thrown, and ends the process.
  watcher.on('error', error => {
    log(`watch error: ${error instanceof Error ? error.message : String(error)}`)
  })

  // The first scan of the paths takes time, and a change made during it
  // starts no run. The `watching` lines are printed when it is done.
  await new Promise<void>(resolve => watcher.once('ready', () => resolve()))

  watchPaths.forEach(path => log(`watching ${path}`))

  return await new Promise<never>(() => {})
}
