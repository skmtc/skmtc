import * as v from 'valibot'
import { readEnv } from '@/lib/env.ts'
import { getJsrBaseUrl } from '@/lib/jsr-registry.ts'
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

const DEFAULT_REGISTRY_URL = 'https://raw.githubusercontent.com/skmtc/skmtc-generators/registry/r/{name}.json'

const PUBLIC_JSR_HOST = 'jsr.io'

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

/**
 * The registry's URL template. `SKMTC_REGISTRY_URL` when it is set. If not,
 * the default registry, and only when JSR is the public one: the default
 * registry holds the source of the packages on jsr.io, and knows nothing
 * about the packages of another JSR registry.
 */
const toRegistryTemplate = (): string | null => {
  const template = readEnv('SKMTC_REGISTRY_URL')

  if (template !== undefined) {
    return template
  }

  return new URL(getJsrBaseUrl()).host === PUBLIC_JSR_HOST ? DEFAULT_REGISTRY_URL : null
}

/** `null` when no registry holds the source of the packages on this JSR registry. */
export const toRegistryItemUrl = ({ packageName, version }: ToRegistryItemUrlArgs): string | null => {
  const template = toRegistryTemplate()

  if (template === null) {
    return null
  }

  if (!template.includes(NAME_PLACEHOLDER)) {
    throw new RegistryItemError(template, `SKMTC_REGISTRY_URL must have ${NAME_PLACEHOLDER} where the item name goes.`)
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
  // `\` and `:` are a separator and a drive or a stream on Windows.
  const isPlain = (segment: string) =>
    segment !== '' && segment !== '.' && segment !== '..' && !/[\\:]/.test(segment)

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

  // The shadcn format also takes a bare name or a URL here. A generator is
  // a published package, so it needs its scope and one version.
  const notPinned = registryDependencies.find(dependency => !GENERATOR_PIN.test(dependency))

  if (notPinned !== undefined) {
    throw new RegistryItemError(url, `the dependency ${notPinned} is not @scope/name@version.`)
  }

  // The registry build writes only `jsr:` and `npm:` pins here. A path or a
  // URL would go into the clone's `deno.json` as it is.
  const notPin = Object.entries(meta.skmtc.imports).find(([, value]) => !/^(jsr|npm):/.test(value))

  if (notPin !== undefined) {
    throw new RegistryItemError(url, `the import ${notPin[0]} is ${notPin[1]}, not a jsr: or npm: pin.`)
  }

  const denoJson = cloneFiles.find(({ path }) => path === DENO_JSON)

  if (denoJson === undefined) {
    throw new RegistryItemError(url, 'it has no deno.json.')
  }

  return {
    moduleName,
    version,
    files: cloneFiles.flatMap(({ path, content }) =>
      path === undefined
        ? []
        : [{ path, content: path === DENO_JSON ? toPackageDenoJson({ content, url, moduleName, version }) : content }]
    ),
    imports: meta.skmtc.imports,
    generators: registryDependencies
  }
}

const DENO_JSON = '/deno.json'

/** `@scope/name@1.2.3`, with a prerelease or build part. */
const GENERATOR_PIN = /^@[^/@\s]+\/[^/@\s]+@\d+\.\d+\.\d+[0-9A-Za-z.+-]*$/

/**
 * The fields of an item's `deno.json` that a clone gets. A field such as
 * `workspace`, `scopes`, `imports` or `unstable` changes how the project
 * builds, and the project's own `deno.json` decides those.
 */
const PACKAGE_FIELDS = ['name', 'version', 'exports', 'license', 'lint']

type ToPackageDenoJsonArgs = {
  content: string
  url: string
  moduleName: string
  version: string
}

/** The item's `deno.json` with only {@link PACKAGE_FIELDS}, checked against the item. */
const toPackageDenoJson = ({ content, url, moduleName, version }: ToPackageDenoJsonArgs): string => {
  const parsed = v.safeParse(v.record(v.string(), v.unknown()), toJson(content, url))

  if (!parsed.success || parsed.output.name !== moduleName || parsed.output.version !== version) {
    throw new RegistryItemError(url, `its deno.json does not name ${moduleName}@${version}.`)
  }

  if (parsed.output.exports === undefined || parsed.output.exports === null) {
    throw new RegistryItemError(url, 'its deno.json has no exports.')
  }

  return JSON.stringify(
    Object.fromEntries(Object.entries(parsed.output).filter(([key]) => PACKAGE_FIELDS.includes(key))),
    null,
    2
  )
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
 * One version of a generator from the registry. `null` when the caller must
 * read it from JSR, which has the same published source:
 * - the registry does not hold it: another scope, another JSR registry, or
 *   a version from before the registry;
 * - the registry gave no answer (no network, a timeout, a 429 or a 5xx).
 *   This prints a line to stderr that names the URL and the reason.
 *
 * An item that the registry serves and that cannot be used throws
 * {@link RegistryItemError}: wrong content must not be skipped silently.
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

  if (url === null) {
    return null
  }

  const toJsr = (reason: string): null => {
    console.error(`Could not read ${url} (${reason}). Reading ${scopeName}/${packageName}@${version} from JSR.`)
    return null
  }

  // No answer is a reason to read JSR. So is a refused net permission for
  // the default registry: a CLI that may reach only JSR cloned from JSR
  // before the registry. For a registry that the user named it is an error:
  // a silent read from JSR would hide that the CLI may not reach it.
  const toReason = (error: unknown): string => {
    const isRefused = error instanceof Deno.errors.NotCapable || error instanceof Deno.errors.PermissionDenied

    if (isRefused && readEnv('SKMTC_REGISTRY_URL') !== undefined) {
      throw new RegistryItemError(
        url,
        `the CLI has no net permission for ${new URL(url).host}. Run it with --allow-net=${new URL(url).host}, or unset SKMTC_REGISTRY_URL.`
      )
    }

    return error instanceof Error ? error.message : String(error)
  }

  // One time limit for the headers and the body.
  const signal = AbortSignal.timeout(timeoutMs)
  const response = await fetch(url, { signal }).catch(toReason)

  if (typeof response === 'string') {
    return toJsr(response)
  }

  if (response.status === 404) {
    await response.body?.cancel()
    return null
  }

  if (!response.ok) {
    await response.body?.cancel()
    return toJsr(`${response.status} ${response.statusText}`)
  }

  // A body that stops or is cut off is no answer. Only a complete body that
  // does not parse is a wrong item.
  const body = await response.text().then(
    text => ({ text }),
    (error: unknown) => ({ reason: toReason(error) })
  )

  if ('reason' in body) {
    return toJsr(body.reason)
  }

  return toRegistryGenerator({ item: toJson(body.text, url), url, scopeName, packageName, version })
}

const toJson = (text: string, url: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    throw new RegistryItemError(url, 'it is not JSON.')
  }
}
