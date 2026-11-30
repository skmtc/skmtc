/**
 * The Deno workspace of the app that a project is a member of. Deno gives
 * a member's files the imports of the workspace root and the packages of
 * the other members, and keeps one lock at the root. It finds the workspace
 * only from the member's own `deno.json`, so a read with another config
 * needs {@link EnclosingWorkspace.toConfig}.
 */

import { exists } from '@std/fs/exists'
import { expandGlob } from '@std/fs/expand-glob'
import { parse } from '@std/jsonc'
import { dirname } from '@std/path/dirname'
import { fromFileUrl } from '@std/path/from-file-url'
import { isGlob } from '@std/path/is-glob'
import { join } from '@std/path/join'
import { resolve } from '@std/path/resolve'
import { SEPARATOR } from '@std/path/constants'
import { toFileUrl } from '@std/path/to-file-url'
import type { RootDenoJson } from '@skmtc/core/DenoJson'
import * as v from 'valibot'

const CONFIG_NAMES = ['deno.json', 'deno.jsonc']

const workspaceSchema = v.object({
  workspace: v.union([v.array(v.string()), v.object({ members: v.array(v.string()) })])
})

/** Deno accepts an import that is not a string, such as `null`, and does not use it. */
const importsSchema = v.record(v.string(), v.unknown())

/** The fields that decide what a member's imports resolve to. Deno reads `null` as no value. */
const rootSchema = v.object({
  name: v.optional(v.unknown()),
  exports: v.optional(v.unknown()),
  imports: v.nullish(importsSchema),
  scopes: v.nullish(v.record(v.string(), importsSchema)),
  links: v.nullish(v.array(v.string()))
})

type Imports = Record<string, unknown>

type WorkspaceRoot = {
  folder: string
  configPath: string
  config: unknown
  /** The paths and patterns of the members. */
  patterns: string[]
}

type WorkspaceConfig = {
  imports: Imports
  scopes: Record<string, Imports>
  links: string[]
}

export type EnclosingWorkspace = {
  /** The lock that a build of the project reads and writes. */
  lockPath: string
  /**
   * A config for any folder that resolves as the project's `deno.json` does
   * in the workspace, with `imports` as the project's own.
   */
  toConfig: (imports: Imports) => WorkspaceConfig
}

type FindEnclosingWorkspaceArgs = {
  projectPath: string
  contents: RootDenoJson
}

/**
 * The workspace that has the project as a member. A project with its own
 * `workspace` is a root, and Deno then ignores the one around it. Deno also
 * ignores one that does not list the project.
 *
 * Throws only when the project is a member and the root's config is not
 * valid. Any other config above the project is not the read's to check.
 */
export const findEnclosingWorkspace = async ({
  projectPath,
  contents
}: FindEnclosingWorkspaceArgs): Promise<EnclosingWorkspace | undefined> => {
  if (contents.workspace !== undefined) return undefined

  const project = resolve(projectPath)
  const root = await findRoot(dirname(project))
  if (root === undefined) return undefined

  const members = await toMemberFolders(root)
  if (!members.includes(project)) return undefined

  const parsed = v.safeParse(rootSchema, root.config)
  if (!parsed.success) {
    throw new Error(`${root.configPath} is not valid: ${v.summarize(parsed.issues)}`)
  }
  const { name, exports, imports: rootImports, scopes, links } = parsed.output

  // A link is how Deno takes a package from a folder, by the rules that it
  // has for a member: by its name, for each `jsr:` range that its version
  // fits, also in other packages, and with its own imports. The root cannot
  // be a link, because its workspace would come with it. A folder with only
  // a package.json is left out: Deno links an npm package only with a
  // node_modules folder, which the read does not have.
  const folders = [
    ...(links ?? []).map(link => toLinkFolder(link, root.folder)),
    ...members.filter(member => member !== project)
  ]
  const linkedFolders = (
    await Promise.all(folders.map(async folder => ((await hasConfig(folder)) ? [folder] : [])))
  ).flat()

  return {
    lockPath: join(root.folder, 'deno.lock'),
    toConfig: imports => ({
      imports: {
        ...toAbsoluteImports(toPackageImports(name, exports), root.folder),
        ...toAbsoluteImports(rootImports ?? {}, root.folder),
        ...toAbsoluteImports(imports, project)
      },
      scopes: Object.fromEntries(
        Object.entries(scopes ?? {}).map(([scope, scopeImports]) => [
          toAbsolute(scope, root.folder),
          toAbsoluteImports(scopeImports, root.folder)
        ])
      ),
      links: linkedFolders
    })
  }
}

/**
 * The nearest folder at or above `folder` whose config has a `workspace`. A
 * config that is empty, broken or unreadable has none. If Deno does not
 * accept it either, the build says so.
 */
const findRoot = async (folder: string): Promise<WorkspaceRoot | undefined> => {
  for (const name of CONFIG_NAMES) {
    const configPath = join(folder, name)
    const config = await readConfig(configPath)

    if (v.is(workspaceSchema, config)) {
      const { workspace } = config
      const patterns = Array.isArray(workspace) ? workspace : workspace.members
      return { folder, configPath, config, patterns }
    }
    // Deno reads the first of the two files that exists.
    if (await exists(configPath)) break
  }

  const parent = dirname(folder)
  return parent === folder ? undefined : await findRoot(parent)
}

const readConfig = async (path: string): Promise<unknown> => {
  try {
    return parse(await Deno.readTextFile(path))
  } catch {
    return undefined
  }
}

/** Deno accepts a path or a `file:` URL. */
const toLinkFolder = (link: string, root: string): string =>
  link.startsWith('file:') ? fromFileUrl(link) : resolve(root, link)

const hasConfig = async (folder: string): Promise<boolean> =>
  (await Promise.all(CONFIG_NAMES.map(name => exists(join(folder, name))))).includes(true)

const toMemberFolders = async ({ folder, patterns }: WorkspaceRoot): Promise<string[]> => {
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

/** The names that a member imports the root's own package by. */
const toPackageImports = (name: unknown, exports: unknown): Imports => {
  if (typeof name !== 'string') return {}

  const entries = typeof exports === 'string' ? { '.': exports } : exports
  return v.is(importsSchema, entries)
    ? Object.fromEntries(
        Object.entries(entries).map(([key, path]) => [`${name}${key.slice(1)}`, path])
      )
    : {}
}

const toAbsoluteImports = (imports: Imports = {}, folder: string): Imports =>
  Object.fromEntries(
    Object.entries(imports).map(([key, value]) => [
      toAbsolute(key, folder),
      typeof value === 'string' ? toAbsolute(value, folder) : value
    ])
  )

/** A path as a URL, which means the same in any folder. Other values stay as they are. */
const toAbsolute = (value: string, folder: string): string =>
  /^\.{0,2}\//.test(value) ? new URL(value, toFileUrl(`${folder}${SEPARATOR}`)).href : value
