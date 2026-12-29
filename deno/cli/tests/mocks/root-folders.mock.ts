import { join } from '@std/path/join'
import { ensureDir } from '@std/fs/ensure-dir'
import { homedir } from 'node:os'
import type { RootLocation } from '@/lib/to-root-path.ts'

/**
 * Run `fn` in a real folder whose Skmtc root is where `rootFrom` says: the
 * folder itself, with no `.skmtc/` in it or above it, or `apps/x` below a
 * folder that has a `.skmtc/`. The folders are below the home folder, where
 * `toRootPath` stops its walk up.
 */
export const withRootFolders = async (
  rootFrom: RootLocation['rootFrom'],
  fn: (rootPath: string) => Promise<void>
): Promise<void> => {
  const rootPath = await Deno.realPath(
    await Deno.makeTempDir({ dir: homedir(), prefix: 'skmtc-root-folders-' })
  )
  const previousFolder = Deno.cwd()

  try {
    if (rootFrom === 'ancestor') {
      await ensureDir(join(rootPath, '.skmtc'))
      await ensureDir(join(rootPath, 'apps', 'x'))
      Deno.chdir(join(rootPath, 'apps', 'x'))
    } else {
      Deno.chdir(rootPath)
    }

    await fn(rootPath)
  } finally {
    Deno.chdir(previousFolder)
    await Deno.remove(rootPath, { recursive: true })
  }
}
