import { encodeHex } from '@std/encoding/hex'
import { ensureDir } from '@std/fs/ensure-dir'
import { join } from '@std/path/join'
import { homedir } from 'node:os'
import { toWorker } from '@/lib/to-worker.ts'
import { toDependencyAgeArgs } from '@/lib/dependency-age.ts'
import { withEnv } from '@/tests/mocks/env.mock.ts'

/** A published version with more than a `mod.ts`. */
export type PublishedVersion = {
  /** Path from the package root, with a leading `/` → contents. */
  files: Record<string, string>
  /** The `exports`. The default is `mod.ts` only. */
  exports?: Record<string, string>
}

/** Package name → version → source of the package's `mod.ts`, or its files. */
export type RegistryPackages = Record<string, Record<string, string | PublishedVersion>>

/**
 * The ticket's shape (#153) in miniature: the worker is built on core
 * 0.1.0; `@skmtc/gen-a@0.1.0` is too, while `@skmtc/gen-a@0.2.0` and
 * `@skmtc/gen-b@0.1.0` moved to core 0.2.0 — so pinning either puts two
 * cores in the graph.
 */
export const twoCoreRegistry: RegistryPackages = {
  '@skmtc/core': {
    '0.1.0': 'export class Definition {}\n',
    '0.2.0': 'export class Definition {}\n'
  },
  '@skmtc/worker': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@0.1.0'",
      'export default (toGenerators: () => unknown) => [Definition, toGenerators]',
      ''
    ].join('\n')
  },
  '@skmtc/gen-a': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@0.1.0'",
      "export default { id: '@skmtc/gen-a', Definition }",
      ''
    ].join('\n'),
    '0.2.0': [
      "import { Definition } from 'jsr:@skmtc/core@0.2.0'",
      "export default { id: '@skmtc/gen-a', Definition }",
      ''
    ].join('\n')
  },
  '@skmtc/gen-b': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@0.2.0'",
      "export default { id: '@skmtc/gen-b', Definition }",
      ''
    ].join('\n')
  }
}

/**
 * Packages that declare `@skmtc/core` as a caret range (#165). The worker
 * and `@skmtc/gen-a@0.1.0` were released on core 0.1.0; `@skmtc/gen-a@0.2.0`
 * was released a patch later, on core 0.1.1. `@skmtc/gen-exact` still pins
 * core 0.1.0 exactly, as generators released before #165 do. Returns a
 * fresh object so a test can publish versions part-way through.
 */
export const toPatchApartRegistry = (): RegistryPackages => ({
  '@skmtc/core': {
    '0.1.0': 'export class Definition {}\n',
    '0.1.1': 'export class Definition {}\n'
  },
  '@skmtc/worker': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@^0.1.0'",
      'export default (toGenerators: () => unknown) => [Definition, toGenerators]',
      ''
    ].join('\n')
  },
  '@skmtc/gen-a': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@^0.1.0'",
      "export default { id: '@skmtc/gen-a', Definition }",
      ''
    ].join('\n'),
    '0.2.0': [
      "import { Definition } from 'jsr:@skmtc/core@^0.1.1'",
      "export default { id: '@skmtc/gen-a', Definition }",
      ''
    ].join('\n')
  },
  '@skmtc/gen-exact': {
    '0.1.0': [
      "import { Definition } from 'jsr:@skmtc/core@0.1.0'",
      "export default { id: '@skmtc/gen-exact', Definition }",
      ''
    ].join('\n')
  }
})

const toChecksum = async (content: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  return `sha256-${encodeHex(new Uint8Array(digest))}`
}

/** Generator registry items by name and version, such as `gen-a@0.1.0`. */
export type RegistryItems = Record<string, unknown>

type HandleRequestArgs = {
  packages: RegistryPackages
  items: RegistryItems
  request: Request
}

const handleRequest = async ({ packages, items, request }: HandleRequestArgs): Promise<Response> => {
  const notFound = new Response('Not found', { status: 404 })
  const item = new URL(request.url).pathname.match(/^\/registry\/(.+)\.json$/)
  if (item) return item[1] in items ? Response.json(items[item[1]]) : notFound

  const match = new URL(request.url).pathname.match(/^\/(@[^/]+\/[^/]+)\/(.+)$/)
  if (!match) return notFound

  const [, packageName, rest] = match
  const versions = packages[packageName]
  if (!versions) return notFound

  if (rest === 'meta.json') {
    const [scope, name] = packageName.slice(1).split('/')
    return Response.json({
      scope,
      name,
      latest: Object.keys(versions).at(-1),
      versions: Object.fromEntries(Object.keys(versions).map(version => [version, {}]))
    })
  }

  const versionMeta = rest.match(/^([^/]+)_meta\.json$/)
  if (versionMeta) {
    const published = toPublishedVersion(versions[versionMeta[1]])
    if (published === undefined) return notFound
    const manifest = await Promise.all(
      Object.entries(published.files).map(async ([path, source]) => [
        path,
        { size: source.length, checksum: await toChecksum(source) }
      ])
    )
    return Response.json({
      manifest: Object.fromEntries(manifest),
      exports: published.exports ?? { '.': './mod.ts' }
    })
  }

  // `Jsr.download` joins the version and the manifest's path with two slashes.
  const file = rest.match(/^([^/]+)\/+(.+)$/)
  const source = file ? toPublishedVersion(versions[file[1]])?.files[`/${file[2]}`] : undefined
  if (source === undefined) return notFound

  const contentType = file?.[2].endsWith('.json') ? 'application/json' : 'application/typescript'
  return new Response(source, { headers: { 'content-type': contentType } })
}

const toPublishedVersion = (
  published: string | PublishedVersion | undefined
): PublishedVersion | undefined =>
  typeof published === 'string' ? { files: { '/mod.ts': published } } : published

/**
 * Serves `packages` as a JSR registry on localhost and points `JSR_URL`
 * at it, so `deno info` / `deno bundle` subprocesses resolve `jsr:`
 * specifiers offline. `DENO_DIR` goes to a temp dir so the fake packages
 * never enter the real Deno cache.
 *
 * It points `SKMTC_REGISTRY_URL` at the same server, so no test reads the
 * live generator registry. The registry holds `items`, and has none by
 * default: `clone` then reads each generator from JSR.
 */
export const withJsrRegistryServer = async (
  packages: RegistryPackages,
  fn: () => Promise<void>,
  items: RegistryItems = {}
): Promise<void> => {
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, request =>
    handleRequest({ packages, items, request })
  )
  const denoDir = await Deno.makeTempDir({ prefix: 'jsr-registry-deno-dir-' })

  try {
    const origin = `http://127.0.0.1:${server.addr.port}`
    await withEnv(
      { JSR_URL: `${origin}/`, SKMTC_REGISTRY_URL: `${origin}/registry/{name}.json`, DENO_DIR: denoDir },
      fn
    )
  } finally {
    await server.shutdown()
    await Deno.remove(denoDir, { recursive: true })
  }
}

type RegistryProjectArgs = {
  /** `@skmtc/gen-a` version the project pins — against {@link twoCoreRegistry}, `0.2.0` puts two cores in the graph. */
  generatorVersion: string
  /** More `deno.json` imports; `gen-*` keys also go into `worker.ts`. */
  imports?: Record<string, string>
}

export type RegistryProject = {
  tempRoot: string
  projectName: string
  projectPath: string
}

/**
 * Creates `.skmtc/api/` in a temp dir inside the home directory (where
 * `toRootPath` looks), pinned to core 0.1.0, worker 0.1.0 and
 * `@skmtc/gen-a@<generatorVersion>` of the served registry, with a `worker.ts`, a placeholder `bundle.js` and a `client.json` that
 * names a schema source — and cd's into it for the duration of `fn`.
 */
export const withRegistryProject = async (
  { generatorVersion, imports = {} }: RegistryProjectArgs,
  fn: (project: RegistryProject) => Promise<void>
): Promise<void> => {
  const tempRoot = await Deno.makeTempDir({ dir: homedir(), prefix: 'registry-project-' })
  const projectName = 'api'
  const projectPath = join(tempRoot, '.skmtc', projectName)
  await ensureDir(join(projectPath, '.settings'))

  const projectImports: Record<string, string> = {
    '@skmtc/core': 'jsr:@skmtc/core@0.1.0',
    '@skmtc/worker': 'jsr:@skmtc/worker@0.1.0',
    '@skmtc/gen-a': `jsr:@skmtc/gen-a@${generatorVersion}`,
    ...imports
  }
  await Deno.writeTextFile(
    join(projectPath, 'deno.json'),
    JSON.stringify({ imports: projectImports })
  )
  await Deno.writeTextFile(
    join(projectPath, 'worker.ts'),
    toWorker({
      generatorIds: Object.keys(projectImports).filter(key => key.startsWith('@skmtc/gen-')),
      // The fixture pins @skmtc/worker 0.1.0, so its worker.ts imports that.
      workerModule: '@skmtc/worker'
    })
  )
  await Deno.writeTextFile(join(projectPath, 'bundle.js'), 'export default undefined\n')
  await Deno.writeTextFile(
    join(tempRoot, 'openapi.json'),
    JSON.stringify({ openapi: '3.0.0', info: { title: 'api', version: '1' }, paths: {} })
  )
  await Deno.writeTextFile(
    join(projectPath, '.settings', 'skmtc.config.json'),
    JSON.stringify({ source: join(tempRoot, 'openapi.json'), settings: { basePath: 'src/api' } })
  )

  const originalCwd = Deno.cwd()
  Deno.chdir(tempRoot)
  try {
    await fn({ tempRoot, projectName, projectPath })
  } finally {
    Deno.chdir(originalCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
}

/**
 * Bundles the project with plain `deno bundle` — the way a CLI without
 * the package-copies check built `bundle.js`.
 */
export const bundleWithoutCheck = async (projectPath: string): Promise<void> => {
  const { success, stderr } = await new Deno.Command('deno', {
    args: ['bundle', ...toDependencyAgeArgs(), '-o', 'bundle.js', 'worker.ts'],
    cwd: projectPath,
    stdout: 'null',
    stderr: 'piped'
  }).output()
  if (!success) throw new Error(new TextDecoder().decode(stderr))
}
