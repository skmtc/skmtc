import * as v from 'valibot'
import { readEnv } from '@/lib/env.ts'
import type { SourceFile } from '@/lib/to-bare-specifiers.ts'

/**
 * The generator registry: one JSON file for each version of a generator,
 * in the format of a shadcn registry item
 * (https://ui.shadcn.com/schema/registry-item.json). `skmtc clone` reads
 * the source of a generator from it.
 *
 * skmtc-generators builds the files (`.scripts/build-registry.ts`) and
 * publishes them on each merge to main. `SKMTC_REGISTRY_URL` names another
 * registry: a URL with `{name}` where the item name goes.
 *
 * The registry has the `@skmtc` generators, from the versions it was first
 * built for. `fetchRegistryItem` gives `null` for any other scope and for a
 * version the registry lacks, and the caller then reads that version from JSR.
 */

/** The scope whose generators the registry holds. */
const REGISTRY_SCOPE = '@skmtc'

const NAME_PLACEHOLDER = '{name}'

const registryItemSchema = v.object({
  name: v.string(),
  registryDependencies: v.optional(v.array(v.string()), []),
  meta: v.object({
    skmtc: v.object({
      id: v.string(),
      version: v.string(),
      imports: v.record(v.string(), v.string())
    })
  }),
  files: v.array(v.object({ target: v.string(), content: v.string() }))
})

/** A generator as the registry serves it. */
export type RegistryGenerator = {
  /** The generator id, such as `@skmtc/gen-zod`. */
  moduleName: string
  version: string
  /** Every file of the clone. Each `path` is from the clone's folder and starts with `/`. */
  files: SourceFile[]
  /** An import-map entry for each package the source imports. No generator is among them. */
  imports: Record<string, string>
  /** The generators the source imports, as `@scope/name@version`. */
  generators: string[]
}

/** The registry answered, and the answer cannot be used. Names the URL. */
export class RegistryItemError extends Error {
  constructor(url: string, reason: string) {
    super(`The registry item at ${url} cannot be used: ${reason}`)
    this.name = 'RegistryItemError'
  }
}

type ToRegistryItemUrlArgs = {
  packageName: string
  /** An exact version. */
  version: string
}

export const toRegistryItemUrl = ({ packageName, version }: ToRegistryItemUrlArgs): string => {
  const template = readEnv('SKMTC_REGISTRY_URL')

  if (!template.includes(NAME_PLACEHOLDER)) {
    throw new Error(`SKMTC_REGISTRY_URL must have ${NAME_PLACEHOLDER} where the item name goes: ${template}`)
  }

  return template.replace(NAME_PLACEHOLDER, `${packageName}@${version}`)
}

type ToClonePathArgs = {
  target: string
  packageName: string
}

/**
 * The path of a file inside the clone's folder, from a target such as
 * `~/gen-zod/src/Zod.ts`. `undefined` for a target that is anywhere else:
 * a registry item writes only into the folder of its own generator.
 */
export const toClonePath = ({ target, packageName }: ToClonePathArgs): string | undefined => {
  const prefix = `~/${packageName}/`

  if (!target.startsWith(prefix)) {
    return undefined
  }

  const segments = target.slice(prefix.length).split('/')
  const isPlain = (segment: string) =>
    segment !== '' && segment !== '.' && segment !== '..' && !segment.includes('\\')

  return segments.every(isPlain) ? `/${segments.join('/')}` : undefined
}

type ToRegistryGeneratorArgs = {
  /** The parsed JSON the registry served. */
  item: unknown
  url: string
  scopeName: string
  packageName: string
  version: string
}

/** Checks an item against the generator and version that were asked for. */
export const toRegistryGenerator = ({
  item,
  url,
  scopeName,
  packageName,
  version
}: ToRegistryGeneratorArgs): RegistryGenerator => {
  const parsed = v.safeParse(registryItemSchema, item)

  if (!parsed.success) {
    throw new RegistryItemError(url, parsed.issues[0].message)
  }

  const { meta, files, registryDependencies } = parsed.output
  const moduleName = `${scopeName}/${packageName}`

  if (meta.skmtc.id !== moduleName || meta.skmtc.version !== version) {
    throw new RegistryItemError(
      url,
      `it holds ${meta.skmtc.id}@${meta.skmtc.version}, not ${moduleName}@${version}.`
    )
  }

  const cloneFiles = files.map(({ target, content }) => ({
    target,
    content,
    path: toClonePath({ target, packageName })
  }))
  const outside = cloneFiles.find(({ path }) => path === undefined)

  if (outside !== undefined) {
    throw new RegistryItemError(url, `the file ${outside.target} is outside ~/${packageName}/.`)
  }

  return {
    moduleName,
    version,
    files: cloneFiles.flatMap(({ path, content }) => (path === undefined ? [] : [{ path, content }])),
    imports: meta.skmtc.imports,
    generators: registryDependencies
  }
}

type FetchRegistryItemArgs = {
  /** With the `@`, such as `@skmtc`. */
  scopeName: string
  packageName: string
  /** An exact version. */
  version: string
  timeoutMs?: number
}

/**
 * One version of a generator from the registry. `null` when the registry
 * does not hold it: another scope, or a version from before the registry.
 * Any other failure throws and names the URL.
 */
export const fetchRegistryItem = async ({
  scopeName,
  packageName,
  version,
  timeoutMs = 10_000
}: FetchRegistryItemArgs): Promise<RegistryGenerator | null> => {
  if (scopeName !== REGISTRY_SCOPE) {
    return null
  }

  const url = toRegistryItemUrl({ packageName, version })
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })

  if (response.status === 404) {
    await response.body?.cancel()
    return null
  }

  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Could not read ${url}: ${response.status} ${response.statusText}.`)
  }

  const item: unknown = await response.json().catch(() => {
    throw new RegistryItemError(url, 'it is not JSON.')
  })

  return toRegistryGenerator({ item, url, scopeName, packageName, version })
}
