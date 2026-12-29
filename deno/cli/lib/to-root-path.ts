import { join } from '@std/path/join'
import { existsSync } from '@std/fs/exists'
import { homedir } from 'node:os'
import { resolve } from '@std/path/resolve'
import { relative } from '@std/path/relative'
import { readEnv } from '@/lib/env.ts'

export const toRootPath = () => {
  let path = Deno.cwd()

  while (isInsideHomedir(path)) {
    if (hasDotSkmtc(path)) {
      return join(path, '.skmtc')
    }

    path = join(path, '..')
  }

  return join(Deno.cwd(), '.skmtc')
}

const hasDotSkmtc = (path: string) => {
  const result = existsSync(join(path, '.skmtc'))

  return result
}

const isInsideHomedir = (path: string) => {
  const resoledHomedir = resolve(homedir())

  const resolvedPath = resolve(path)

  return resolvedPath.startsWith(resoledHomedir) && resolvedPath !== resoledHomedir
}

export const toRelativeRootPath = () => {
  // Check if we're in test mode with a mock path
  // @ts-ignore - mock for testing
  if (globalThis.__mockToRelativeRootPath) {
    // @ts-ignore - mock for testing
    return globalThis.__mockToRelativeRootPath
  }

  const homePath = readEnv('HOME')

  const appRootPath = toAbsoluteRootPath()

  if (!homePath) {
    return appRootPath
  }

  const relativePath = relative(homePath, appRootPath)

  return join('~', relativePath)
}

export const toAbsoluteRootPath = () => {
  const appRootPath = join(toRootPath(), '..')

  return appRootPath
}

export type RootLocation = {
  /** The absolute path of the folder that holds `.skmtc/`. */
  rootPath: string
  /** Whether that folder is the current folder or one above it. */
  rootFrom: 'currentFolder' | 'ancestor'
}

export const toRootLocation = (): RootLocation => {
  const rootPath = toAbsoluteRootPath()

  return { rootPath, rootFrom: rootPath === Deno.cwd() ? 'currentFolder' : 'ancestor' }
}

/** The warning of `init` when the root is a folder above. `undefined` when it is the current folder. */
export const toAncestorRootText = ({ rootPath, rootFrom }: RootLocation): string | undefined =>
  rootFrom === 'currentFolder'
    ? undefined
    : `Warning: the Skmtc root is "${rootPath}", a folder above the current folder, and ` +
      'basePath is relative to that root. For a root in the current folder, run ' +
      '`mkdir .skmtc`, then `skmtc init` again.'
