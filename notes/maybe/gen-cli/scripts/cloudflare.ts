/**
 * Runs the generator over Cloudflare's Forge-annotated OpenAPI document, the
 * one cloudflare/cf builds its CLI from, and reports what it makes: results,
 * errors by message, files and timings, then whether the generated CLI
 * type-checks and starts.
 *
 * The document is pinned to cf's release and cached in `scripts/.cache/`.
 * The script plays the consumer, as cf does with this document:
 *
 * - It chooses cf's operations with one `client.json` `include` entry: those
 *   that cf's normalize step does not mark `x-forge-skip` (from
 *   `x-fern-ignore`), and whose `x-fern-audiences`, when set, names `cf-cli`.
 * - It folds the generator's enrichment seed into `client.json`, as the hub
 *   does with `skmtc describe`'s defaults (spec §4.1).
 *
 * Usage: deno task real
 */
import { clientSettings, type IncludePaths, isMethod, type Method, type SystemSettings } from '@skmtc/core'
import { dirname, fromFileUrl, join } from '@std/path'
import * as v from 'valibot'
import { defaults, id, run } from '../test/run.ts'
import { toDocumentObject, toResultTypes } from '../test/support.ts'

// As in cloudflare/cf `packages/cli/generate.ts` (`FORGE_OPENAPI_VERSION`), the release cf's
// committed commands are built from, so that a command compares with cf's on the same document.
const releaseSha = '8340c3b1a7398334c201a86a5bf679aae28b715e'
const release = `openapi@${releaseSha}`
const assetUrl = `https://github.com/cloudflare/forge/releases/download/${release}/openapi.forge.json`
const cliAudience = 'cf-cli'

const here = dirname(fromFileUrl(import.meta.url))
const cache = join(here, '.cache')
// scripts → gen-cli → maybe → notes → the worktree → skmtc-worktrees →
// skmtc-root, then the cli-sandbox's Cloudflare project.
const sandbox = join(here, '../../../../../..', 'cli-sandbox/cloudflare')
// Named after the release: a new release is fetched, not read from an older cached file.
const documentPath = join(cache, `openapi.forge.${releaseSha.slice(0, 8)}.json`)
const project = join(cache, 'project')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The cached document, else the release asset, cached. */
const readDocument = async (): Promise<unknown> => {
  try {
    return JSON.parse(await Deno.readTextFile(documentPath))
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) {
      throw error
    }
  }

  const response = await fetch(assetUrl)

  if (!response.ok) {
    throw new Error(`GET ${assetUrl}: ${response.status} ${response.statusText}`)
  }

  const text = await response.text()

  await Deno.mkdir(cache, { recursive: true })
  await Deno.writeTextFile(documentPath, text)

  return JSON.parse(text)
}

/** Milliseconds since `start`, rounded. */
const since = (start: number): number => Math.round(performance.now() - start)

const document = toDocumentObject(await readDocument(), 'openapi.forge.json')

/** Whether cf builds a command for `operation`: its normalize skip and its audience filter. */
const isCfOperation = (operation: Record<string, unknown>): boolean => {
  const skip = operation['x-forge-skip'] ?? operation['x-fern-ignore']
  const audiences = operation['x-fern-audiences']
  const audienceOk = audiences === undefined || audiences === null ||
    (Array.isArray(audiences) ? audiences.includes(cliAudience) : audiences === cliAudience)

  return skip !== true && audienceOk
}

// The stock gen-zod names `stream_watermarkAtUpload` and
// `stream_watermark_at_upload` both `streamWatermarkAtUpload`, so the two
// operations that use them fail the run with `Registered definition
// mismatch`. The cli-sandbox's gen-zod clone gave them two names. Left out
// until skmtc-generators fixes the name.
const NAME_COLLISIONS: Record<string, string> = {
  '/accounts/{account_id}/stream/copy': 'post',
  '/accounts/{account_id}/stream/direct_upload': 'post',
}

const isNameCollision = (path: string, method: string): boolean => NAME_COLLISIONS[path] === method

const include: IncludePaths = Object.fromEntries(
  Object.entries(document.paths).flatMap(([path, pathItem]) => {
    // `unknown`: the x-fern-* keys are not keys the OpenAPI types know.
    const methods = Object.entries(pathItem ?? {}).flatMap(([method, operation]: [string, unknown]): [
      Method,
      string[],
    ][] =>
      isMethod(method) && isRecord(operation) && isCfOperation(operation) && !isNameCollision(path, method)
        ? [[method, []]]
        : [])

    return methods.length > 0 ? [[path, Object.fromEntries(methods)]] : []
  }),
)
const includeCount = Object.values(include).flatMap((methods) => Object.keys(methods ?? {})).length

// cf's reading of properties next to a `oneOf` (edge case U10), as the consumer sets it with
// `option: false` property overrides (spec R17e). Core merges those properties into each member,
// so only the document as written shows which properties were next to the `oneOf`.

/** The value at a JSON pointer in the document: `#/components/schemas/Name`. */
const atPointer = (pointer: string): unknown =>
  pointer.slice(2).split('/').reduce<unknown>(
    (node, part) => isRecord(node) ? node[part.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined,
    document,
  )

/** A schema as the document writes it, with its `$ref`s followed. */
const toRaw = (value: unknown, seen: readonly string[] = []): Record<string, unknown> | undefined => {
  if (!isRecord(value)) {
    return undefined
  }

  const ref = value.$ref

  if (typeof ref !== 'string') {
    return value
  }

  return seen.includes(ref) ? undefined : toRaw(atPointer(ref), [...seen, ref])
}

/** What a schema and its `allOf` members write: their properties, and the first `oneOf`. */
type RawShape = {
  properties: Record<string, unknown>
  oneOf: unknown[] | undefined
}

const toShape = (value: unknown, depth = 0): RawShape => {
  const schema = toRaw(value)

  if (schema === undefined || depth > 8) {
    return { properties: {}, oneOf: undefined }
  }

  const parts = (Array.isArray(schema.allOf) ? schema.allOf : []).map((member) => toShape(member, depth + 1))
  const own = isRecord(schema.properties) ? schema.properties : {}

  return {
    properties: Object.assign({}, own, ...parts.map(({ properties }) => properties)),
    oneOf: Array.isArray(schema.oneOf) ? schema.oneOf : parts.find(({ oneOf }) => oneOf !== undefined)?.oneOf,
  }
}

/** The property names of a `oneOf`'s members, and of their own members one level down. */
const toMemberNames = (oneOf: unknown[]): string[] => [
  ...new Set(oneOf.flatMap((member) => {
    const shape = toShape(member)

    return [...Object.keys(shape.properties), ...(shape.oneOf === undefined ? [] : toMemberNames(shape.oneOf))]
  })),
]

/** The keywords that give cf a flag kind: a property without one gets no flag in cf. */
const TYPED_KEYWORDS: readonly string[] = ['type', 'enum', 'const', 'properties', 'items', 'oneOf', 'anyOf', 'allOf']

/** The property names that a member of the `oneOf` writes with a type, as cf flags them. */
const toTypedMemberNames = (oneOf: unknown[]): string[] => [
  ...new Set(oneOf.flatMap((member) =>
    Object.entries(toShape(member).properties).flatMap(([name, schema]) => {
      const raw = toRaw(schema)

      return raw !== undefined && TYPED_KEYWORDS.some((keyword) => keyword in raw) ? [name] : []
    })
  )),
]

/**
 * `option: false` for each body property that cf gives no flag in a U10 shape, by wire name.
 * At the top of the body (cf's `bodyProperties`), properties next to a `oneOf` keep their
 * flags and the members' own properties get none. Inside a property (cf's
 * `propertiesFromSchema`), the members' typed properties get the flags and the others none.
 */
const toUnionOverrides = (body: unknown): Record<string, { option: false }> => {
  const top = toShape(body)
  const siblings = Object.keys(top.properties)
  const overrides: Record<string, { option: false }> = {}

  if (siblings.length > 0 && top.oneOf !== undefined) {
    for (const name of toMemberNames(top.oneOf).filter((name) => !siblings.includes(name))) {
      overrides[name] = { option: false }
    }
  }

  const walk = (properties: Record<string, unknown>, prefix: string[]): void => {
    // As cf, four objects deep at most.
    if (prefix.length > 3) {
      return
    }

    for (const [name, value] of Object.entries(properties)) {
      const shape = toShape(value)
      const path = [...prefix, name]

      if (shape.oneOf !== undefined && Object.keys(shape.properties).length > 0) {
        const typed = toTypedMemberNames(shape.oneOf)

        for (const child of new Set([...Object.keys(shape.properties), ...toMemberNames(shape.oneOf)])) {
          if (!typed.includes(child)) {
            overrides[[...path, child].join('.')] = { option: false }
          }
        }
      } else {
        walk(shape.properties, path)
      }
    }
  }

  // A pure union body gives its members' properties, as cf's oneOfConstraints does.
  const flagged = siblings.length > 0 || top.oneOf === undefined
    ? top.properties
    : Object.assign({}, ...top.oneOf.map((member) => toShape(member).properties))

  walk(flagged, [])

  return overrides
}

/** The overrides of cf's operations whose bodies have a U10 shape: path, method and overrides. */
const unionOverrides = Object.entries(document.paths).flatMap(([path, pathItem]) =>
  Object.entries(pathItem ?? {}).flatMap(([method, operation]: [string, unknown]) => {
    if (!isMethod(method) || !isRecord(operation) || !isCfOperation(operation)) {
      return []
    }

    const content = toRaw(operation.requestBody)?.content
    const media = isRecord(content) ? content['application/json'] ?? Object.values(content)[0] : undefined
    const overrides = toUnionOverrides(isRecord(media) ? media.schema : undefined)

    return Object.keys(overrides).length === 0 ? [] : [{ path, method, overrides }]
  })
)

let start = performance.now()

// Cloudflare's envelopes contradict on purpose (`success: true` in the common response,
// `success: false` in an error one): the later allOf member wins, as in Forge. A `not`
// is kept on the schema and left out of the check, as Forge and cf leave it out. The seed
// parses with the same settings as the run, or an operation that only parses with them
// has no names from Fern.
// `anyOf: unknown` as cf reads it: an `anyOf` gets no flags, and the properties next to it do.
const system: SystemSettings = { allOf: 'latestWins', not: 'unknown', anyOf: 'unknown' }
const seed = defaults({ document, settings: { system } }) ?? {}

// The seed with the U10 overrides folded in, at path → method → main → properties.
const enriched = unionOverrides.reduce<Record<string, unknown>>((all, { path, method, overrides }) => {
  const pathEntry = isRecord(all[path]) ? all[path] : {}
  const methodEntry = isRecord(pathEntry[method]) ? pathEntry[method] : {}
  const main = isRecord(methodEntry.main) ? methodEntry.main : {}
  const properties = isRecord(main.properties) ? main.properties : {}
  const wires = [...new Set([...Object.keys(properties), ...Object.keys(overrides)])]
  const merged = Object.fromEntries(wires.map((wire) => {
    const own = properties[wire]

    return [wire, { ...(isRecord(own) ? own : {}), ...overrides[wire] }]
  }))

  return { ...all, [path]: { ...pathEntry, [method]: { ...methodEntry, main: { ...main, properties: merged } } } }
}, { ...seed })

const settings = v.parse(clientSettings, {
  basePath: './src',
  enrichments: {
    [id]: {
      ...enriched,
      _generator: {
        bin: 'cf',
        // The document's info.description is a welcome for its docs site.
        description: 'Commands for the Cloudflare API.',
        envPrefix: 'CLOUDFLARE',
        // As cf and wrangler read the token. The document's security needs all three schemes at
        // once on 1,079 operations; the API takes the token, or the email and the key.
        auth: { api_token: { env: 'CLOUDFLARE_API_TOKEN' } },
        security: [['api_token'], ['api_email', 'api_key']],
        contextParameters: {
          account_id: { option: 'account', env: 'CLOUDFLARE_ACCOUNT_ID' },
          zone_id: { option: 'zone', env: 'CLOUDFLARE_ZONE_ID' },
        },
        // As cf's account-or-zone commands: the account, unless --zone is given.
        scopeParameters: {
          account_or_zone: {
            id: 'account_or_zone_id',
            scopes: [{ value: 'accounts', context: 'account_id' }, { value: 'zones', context: 'zone_id' }],
          },
        },
      },
    },
  },
  include: [{ [id]: include }],
  system,
})
const seedMs = since(start)

start = performance.now()

const { artifacts, manifest, logs } = run({ document, settings })
const generateMs = since(start)
const rssMb = Math.round(Deno.memoryUsage().rss / 1024 / 1024)

const results = Object.entries(
  Object.groupBy(toResultTypes(manifest.results), (result) => result),
).map(([result, items]) => [result, items?.length ?? 0])

const errors = Object.entries(
  Object.groupBy(
    logs.filter(({ level }) => level === 'ERROR'),
    ({ error, message }) => (error?.message ?? message).split('\n')[0].replace(/'[^']*'/g, "'…'").slice(0, 140),
  ),
)
  .map(([message, lines]) => ({ message, count: lines?.length ?? 0, example: lines?.[0]?.trail }))
  .toSorted((a, b) => b.count - a.count)

const paths = Object.keys(artifacts)
const indexFiles = paths.filter((path) => path.endsWith('/index.generated.ts'))
const bytes = Object.values(artifacts).reduce((total, content) => total + content.length, 0)

console.log(`Document: ${Object.keys(document.paths).length} paths, ${release}`)
console.log(`Seed: ${Object.keys(seed).length} paths, in ${seedMs} ms`)
console.log(`Include: ${includeCount} operations cf builds`)
console.log(
  `U10 overrides: ${unionOverrides.length} operations, ${
    unionOverrides.flatMap(({ overrides }) => Object.keys(overrides)).length
  } properties`,
)
console.log(`Generate: ${generateMs} ms, rss ${rssMb} MB`)
console.log(`Results: ${results.map(([result, count]) => `${result} ${count}`).join(', ')}`)
console.log(`Files: ${paths.length} (${indexFiles.length} index files), ${Math.round(bytes / 1024)} KB`)
console.log(`Errors by message (${errors.length} kinds):`)

for (const { message, count, example } of errors.slice(0, 15)) {
  console.log(`  ${count}  ${message}\n      e.g. ${example ?? 'no trail'}`)
}

await Deno.writeTextFile(
  join(cache, 'report.json'),
  `${JSON.stringify({ release, seedMs, generateMs, rssMb, results, errors, files: paths.length }, null, 2)}\n`,
)

// The run's manifest, as `skmtc generate` writes it: results and parse issues, to read after a run.
await Deno.writeTextFile(join(cache, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

// The generated CLI in a project of its own, with the sandbox's base files and imports.
await Deno.remove(project, { recursive: true }).catch(() => {})

for (const [path, content] of Object.entries(artifacts)) {
  await Deno.mkdir(dirname(join(project, path)), { recursive: true })
  await Deno.writeTextFile(join(project, path), content)
}

await Deno.mkdir(join(project, 'src/cli/lib'), { recursive: true })

for await (const entry of Deno.readDir(join(sandbox, 'src/cli/lib'))) {
  if (entry.isFile) {
    await Deno.copyFile(join(sandbox, 'src/cli/lib', entry.name), join(project, 'src/cli/lib', entry.name))
  }
}

const sandboxConfig: unknown = JSON.parse(await Deno.readTextFile(join(sandbox, 'deno.json')))
const imports = isRecord(sandboxConfig) && isRecord(sandboxConfig.imports) ? sandboxConfig.imports : {}

await Deno.writeTextFile(join(project, 'deno.json'), JSON.stringify({ imports }))
await Deno.copyFile(join(sandbox, 'src/bin.ts'), join(project, 'bin.ts'))

/** One `deno` call in the project: exit code, time and the first lines of stderr. */
const deno = async (args: string[]): Promise<void> => {
  const started = performance.now()
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), { args, cwd: project, stdin: 'null' })
    .output()
  const err = new TextDecoder().decode(stderr).split('\n').slice(0, 12).join('\n    ')
  const out = new TextDecoder().decode(stdout).split('\n').slice(0, 12).join('\n    ')

  console.log(`\n$ deno ${args.join(' ')}\n  exit ${code}, ${since(started)} ms\n    ${out}\n    ${err}`)
}

await deno(['check', '--quiet', 'bin.ts'])
await deno(['run', '--quiet', '--allow-read', '--allow-env', '--allow-net', 'bin.ts', '--help'])

console.log(`\nProject: ${project}`)
