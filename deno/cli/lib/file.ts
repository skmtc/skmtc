import { ensureDir } from '@std/fs/ensure-dir'
import { parse } from '@std/path/parse'

export const readTextFile = async (path: string): Promise<string | undefined> => {
  try {
    return await Deno.readTextFile(path)
  } catch (_error) {
    return undefined
  }
}

/** Writes a file and the folders above it. Throws when it cannot. */
export const writeFileOrThrow = async (path: string, content: string) => {
  const { dir } = parse(path)

  await ensureDir(dir)

  await Deno.writeTextFile(path, content, { create: true })
}

/** {@link writeFileOrThrow}, but a failure is only logged. */
export const writeFileSafeDir = async (path: string, content: string) => {
  try {
    await writeFileOrThrow(path, content)
  } catch (error) {
    console.error(error)
  }
}
