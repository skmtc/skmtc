import { copy } from '@std/fs/copy'
import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'

type SavedPath = {
  path: string
  /** The copy. `undefined` when the path did not exist. */
  backupPath: string | undefined
}

/**
 * Copies of files and folders, taken just before a command writes to them.
 * When the command fails, {@link restore} puts them back. Before the first
 * {@link save}, it changes nothing.
 */
export class FileBackup {
  #directory: string | undefined
  #saved: SavedPath[] = []

  /** Copies each path that exists, and records the others, which a restore deletes. */
  async save(paths: string[]): Promise<void> {
    const directory = await Deno.makeTempDir({ prefix: 'skmtc-backup-' })
    this.#directory = directory

    this.#saved = await Promise.all(
      Array.from(new Set(paths), async (path, index) => {
        if (!(await exists(path))) return { path, backupPath: undefined }

        const backupPath = join(directory, String(index))
        await copy(path, backupPath, { preserveTimestamps: true })
        return { path, backupPath }
      })
    )
  }

  /**
   * Makes every saved path what it was. When that fails, it keeps the copies
   * and throws an error that says where they are.
   */
  async restore(): Promise<void> {
    try {
      await Promise.all(this.#saved.map(restorePath))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const directory = this.#directory
      this.#directory = undefined
      throw new Error(
        `The command failed, and its changes could not be undone: ${message}\n` +
          `The files as they were are in ${directory}:\n` +
          this.#saved
            .flatMap(({ path, backupPath }) =>
              backupPath === undefined ? [] : [`  ${backupPath} is ${path}`]
            )
            .join('\n'),
        { cause: error }
      )
    }
  }

  /** Deletes the copies. */
  async dispose(): Promise<void> {
    if (this.#directory !== undefined) {
      await Deno.remove(this.#directory, { recursive: true })
      this.#directory = undefined
    }
  }
}

const restorePath = async ({ path, backupPath }: SavedPath): Promise<void> => {
  if (await exists(path)) {
    await Deno.remove(path, { recursive: true })
  }
  if (backupPath !== undefined) {
    await copy(backupPath, path, { preserveTimestamps: true })
  }
}
