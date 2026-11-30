import { copy } from '@std/fs/copy'
import { join } from '@std/path/join'

type SavedPath = {
  path: string
  /** The copy. `undefined` when the path did not exist. */
  backupPath: string | undefined
}

/**
 * Copies of files and folders, taken just before a command writes to them.
 * When the command fails, {@link restore} puts them back. Before
 * {@link save} completes, it changes nothing.
 */
export class FileBackup {
  #directory: string | undefined
  #saved: SavedPath[] = []

  /** Copies each path that exists, and records the others, which a restore deletes. */
  async save(paths: string[]): Promise<void> {
    const directory = await Deno.makeTempDir({ prefix: 'skmtc-backup-' })
    this.#directory = directory

    // A write to a linked file changes its target, and a rename replaces
    // the link, so both are saved.
    const targets = await Promise.all(paths.map(toLinkedFile))
    const allPaths = new Set([...paths, ...targets.flat()])

    this.#saved = await Promise.all(
      Array.from(allPaths, async (path, index) => {
        if (!(await pathExists(path))) return { path, backupPath: undefined }

        // Without timestamps: to set them on a copied link, `copy` needs
        // the link's target, which a relative link does not have here.
        const backupPath = join(directory, String(index))
        await copy(path, backupPath)
        return { path, backupPath }
      })
    )
  }

  /**
   * Makes every saved path what it was before `failure`. When that fails,
   * it keeps the copies, and throws an error with `failure` and where they
   * are.
   */
  async restore(failure: unknown): Promise<void> {
    try {
      await Promise.all(this.#saved.map(restorePath))
    } catch (error) {
      const directory = this.#directory
      this.#directory = undefined
      const copies = this.#saved.flatMap(({ path, backupPath }) =>
        backupPath === undefined ? [] : [`  ${backupPath} is ${path}`]
      )
      throw new Error(
        [
          toMessage(failure),
          '',
          `The command could not put the project's files back: ${toMessage(error)}`,
          `The files as they were are in ${directory}:`,
          ...copies
        ].join('\n'),
        { cause: failure }
      )
    }
  }

  /** Deletes the copies. A copy that stays does no harm, so this does not fail. */
  async dispose(): Promise<void> {
    if (this.#directory !== undefined) {
      await Deno.remove(this.#directory, { recursive: true }).catch(() => undefined)
      this.#directory = undefined
    }
  }
}

const toMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Whether there is something at `path`. A link with no target counts. */
const pathExists = async (path: string): Promise<boolean> => {
  try {
    await Deno.lstat(path)
    return true
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false
    throw error
  }
}

/** The file that `path` links to, when it is a link to a file. */
const toLinkedFile = async (path: string): Promise<string[]> => {
  if (!(await pathExists(path)) || !(await Deno.lstat(path)).isSymlink) return []

  const target = await Deno.realPath(path).catch(() => undefined)
  return target !== undefined && (await Deno.stat(target)).isFile ? [target] : []
}

const restorePath = async ({ path, backupPath }: SavedPath): Promise<void> => {
  if (await pathExists(path)) {
    await Deno.remove(path, { recursive: true })
  }
  if (backupPath !== undefined) {
    await copy(backupPath, path)
  }
}
