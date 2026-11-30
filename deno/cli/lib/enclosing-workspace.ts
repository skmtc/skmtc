/**
 * The Deno workspace of the app that a project is a member of. Deno gives
 * a member's files the imports of the workspace root and the packages of
 * the other members, and keeps one lock at the root. It finds the workspace
 * only from the member's own `deno.json`, so a read with another config
 * needs {@link EnclosingWorkspace.toConfig}.
 */

import { expandGlob } from '@std/fs/expand-glob'
import { parse } from '@std/jsonc'
import { dirname } from '@std/path/dirname'
import { isGlob } from '@std/path/is-glob'
import { join } from '@std/path/join'
import { resolve } from '@std/path/resolve'
import { SEPARATOR } from '@std/path/constants'
import { toFileUrl } from '@std/path/to-file-url'
import type { RootDenoJson } from '@skmtc/core/DenoJson'
import * as v from 'valibot'

const importsSchema = v.record(v.string(), v.string())

const configSchema = v.object({
  name: v.optional(v.string()),
  exports: v.optional(v.union([v.string(), importsSchema])),
  imports: v.optional(importsSchema),
  scopes: v.optional(v.record(v.string(), importsSchema)),
  workspace: v.optional(
    v.union([v.array(v.string()), v.object({ members: v.optional(v.array(v.string())) })])
  )
})

type Config = v.InferOutput<typeof configSchema>

type ConfigFolder = {
  folder: string
  config: Config
}

type Imports = Record<string, string>

export type EnclosingWorkspace = {
  /** The lock that a build of the project reads and writes. */
  lockPath: string
  /**
   * A config for any folder that resolves as the project's `deno.json` does
   * in the workspace, with `imports` as the project's own.
   */
  toConfig: (imports: Imports) => { imports: Imports; scopes: Record<string, Imports> }
}

type FindEnclosingWorkspaceArgs = {
  projectPath: string
  contents: RootDenoJson
}

/**
 * The workspace that has the project as a member. A project with its own
 * `workspace` is a root, and Deno then ignores the one around it. Deno also
 * ignores one that does not list the project.
 */
export const findEnclosingWorkspace = async ({
  projectPath,
  contents
}: FindEnclosingWorkspaceArgs): Promise<EnclosingWorkspace | undefined> => {
  if (contents.workspace !== undefined) return undefined

  const project = resolve(projectPath)
  const root = await findRoot(dirname(project))
  if (root === undefined) return undefined

  const folders = await toMemberFolders(root)
  if (!folders.includes(project)) return undefined

  const others = (
    await Promise.all(folders.filter(folder => folder !== project).map(readConfigFolder))
  ).flatMap(member => (member === undefined ? [] : [member]))

  return {
    lockPath: join(root.folder, 'deno.lock'),
    toConfig: imports => ({
      imports: {
        ...Object.assign({}, ...[root, ...others].map(toPackageImports)),
        ...toAbsoluteImports(root.config.imports, root.folder),
        ...toAbsoluteImports(imports, project)
      },
      scopes: Object.fromEntries([
        ...Object.entries(root.config.scopes ?? {}).map(([scope, scopeImports]) => [
          toAbsolute(scope, root.folder),
          toAbsoluteImports(scopeImports, root.folder)
        ]),
        ...others.map(({ folder, config }) => [
          toFolderUrl(folder).href,
          toAbsoluteImports(config.imports, folder)
        ])
      ])
    })
  }
}

/** The nearest config at or above `folder` that has a `workspace`. */
const findRoot = async (folder: string): Promise<ConfigFolder | undefined> => {
  const found = await readConfigFolder(folder)
  if (found?.config.workspace !== undefined) return found

  const parent = dirname(folder)
  return parent === folder ? undefined : await findRoot(parent)
}

const readConfigFolder = async (folder: string): Promise<ConfigFolder | undefined> => {
  const text =
    (await readOptional(join(folder, 'deno.json'))) ??
    (await readOptional(join(folder, 'deno.jsonc')))
  if (text === undefined) return undefined

  return { folder, config: v.parse(configSchema, parse(text)) }
}

const readOptional = async (path: string): Promise<string | undefined> => {
  try {
    return await Deno.readTextFile(path)
  } catch (error) {
    // A parent folder that cannot be read has no config to find.
    if (error instanceof Deno.errors.NotFound || error instanceof Deno.errors.PermissionDenied) {
      return undefined
    }
    throw error
  }
}

const toMemberFolders = async ({ folder, config }: ConfigFolder): Promise<string[]> => {
  const { workspace = [] } = config
  const patterns = Array.isArray(workspace) ? workspace : (workspace.members ?? [])
  const included = patterns.filter(pattern => !pattern.startsWith('!'))
  const excluded = patterns.flatMap(pattern => (pattern.startsWith('!') ? [pattern.slice(1)] : []))

  const toFolders = async (globs: string[]): Promise<string[]> =>
    (await Promise.all(globs.map(glob => expandMember(folder, glob)))).flat()
  const excludedFolders = await toFolders(excluded)

  return (await toFolders(included)).filter(member => !excludedFolders.includes(member))
}

const expandMember = async (root: string, pattern: string): Promise<string[]> => {
  if (!isGlob(pattern)) return [resolve(root, pattern)]

  const entries = await Array.fromAsync(expandGlob(pattern, { root }))
  return entries.flatMap(({ path, isDirectory }) => (isDirectory ? [resolve(path)] : []))
}

/** A package of the workspace, by the names that its members import it by. */
const toPackageImports = ({ folder, config }: ConfigFolder): Imports => {
  const { name, exports } = config
  if (name === undefined || exports === undefined) return {}

  const entries = Object.entries(typeof exports === 'string' ? { '.': exports } : exports)
  return Object.fromEntries(
    entries.map(([key, path]) => [`${name}${key.slice(1)}`, toAbsolute(path, folder)])
  )
}

const toAbsoluteImports = (imports: Imports = {}, folder: string): Imports =>
  Object.fromEntries(
    Object.entries(imports).map(([key, value]) => [
      toAbsolute(key, folder),
      toAbsolute(value, folder)
    ])
  )

/** A path as a URL, which means the same in any folder. Other values stay as they are. */
const toAbsolute = (value: string, folder: string): string =>
  /^\.{0,2}\//.test(value) ? new URL(value, toFolderUrl(folder)).href : value

const toFolderUrl = (folder: string): URL => toFileUrl(`${folder}${SEPARATOR}`)
