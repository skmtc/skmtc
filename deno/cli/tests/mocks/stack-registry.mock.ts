import { ensureDir } from '@std/fs/ensure-dir'
import { walk } from '@std/fs/walk'
import { dirname } from '@std/path/dirname'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { relative } from '@std/path/relative'
import { homedir } from 'node:os'
import { Manager } from '@/lib/manager.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import type { PublishedVersion, RegistryPackages } from '@/tests/mocks/jsr-registry-server.mock.ts'

type ToFixtureGeneratorArgs = {
  id: string
  version?: string
  /** The `@skmtc/core` range in its `deno.json`. Its source imports the same range. */
  core?: string
  /** Generators it imports, with their ranges, and whose projection its entry declares. */
  inserts?: Record<string, string>
  /** Generators it imports and does not declare. */
  imports?: Record<string, string>
  /** Ids its entry declares without an import of their package. */
  declares?: string[]
  /** The id of its entry, when it is not the name of the package. */
  entryId?: string
}

const toSpecifiers = (packages: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(packages).map(([name, range]) => [name, `jsr:${name}@${range}`])
  )

/** A published generator, with the model entry that core runs. */
export const toFixtureGenerator = ({
  id,
  version = '0.1.0',
  core = '^0.1.0',
  inserts = {},
  imports = {},
  declares = [],
  entryId = id
}: ToFixtureGeneratorArgs): PublishedVersion => {
  const specifiers = toSpecifiers({ '@skmtc/core': core, ...inserts, ...imports })
  const toImports = (names: string[], prefix: string) =>
    names.map(
      (name, index) =>
        `import { Projection as ${prefix}${index} } from '${toSpecifiers({ ...inserts, ...imports })[name]}'`
    )
  const inserted = Object.keys(inserts).map((_name, index) => `Inserted${index}`)
  const imported = Object.keys(imports).map((_name, index) => `Imported${index}`)
  const declared = declares.map(declaredId => `{ id: '${declaredId}', type: 'model' }`)

  return {
    files: {
      '/deno.json': JSON.stringify({ name: id, version, exports: './mod.ts', imports: specifiers }),
      '/mod.ts': [
        `import { toModelEntry } from '${specifiers['@skmtc/core']}'`,
        ...toImports(Object.keys(inserts), 'Inserted'),
        ...toImports(Object.keys(imports), 'Imported'),
        `export class Projection { static id = '${id}'; static type = 'model'; static toExportPath() { return '' } }`,
        `export const helpers = [${imported.join(', ')}]`,
        'export default toModelEntry({',
        `  id: '${entryId}',`,
        `  projections: [${['Projection', ...inserted, ...declared].join(', ')}],`,
        '  transform() {}',
        '})',
        ''
      ].join('\n')
    }
  }
}

/** `generators`, keyed as the registry serves them, with a small core and worker. */
export const toStackRegistry = (
  generators: ToFixtureGeneratorArgs[]
): RegistryPackages => {
  const core = 'export const toModelEntry = (entry: unknown) => entry\n'

  return generators.reduce<RegistryPackages>(
    (packages, generator) => ({
      ...packages,
      [generator.id]: {
        ...packages[generator.id],
        [generator.version ?? '0.1.0']: toFixtureGenerator(generator)
      }
    }),
    {
      '@skmtc/core': { '0.1.0': core, '0.2.0': core },
      '@skmtc/worker': {
        '0.1.0': "import 'jsr:@skmtc/core@^0.1.0'\nexport default (entries: unknown) => entries\n"
      }
    }
  )
}

/**
 * This workspace's core as a published version, in one file with no
 * imports, so a fixture project can run `generate` with no network.
 */
export const toRealCore = async (): Promise<PublishedVersion> => {
  const cliPath = fromFileUrl(new URL('../..', import.meta.url))
  const directory = await Deno.makeTempDir({ prefix: 'skmtc-real-core-' })

  try {
    const entryPath = join(directory, 'entry.ts')
    const corePath = join(cliPath, '..', 'core')
    await Deno.writeTextFile(
      entryPath,
      [
        `export * from ${JSON.stringify(new URL('../../../core/mod.ts', import.meta.url).href)}`,
        `export { default as toWorker } from ${JSON.stringify(new URL('../../../core/worker/mod.ts', import.meta.url).href)}`,
        ''
      ].join('\n')
    )
    const { success, stderr } = await new Deno.Command('deno', {
      args: [
        'bundle',
        '--frozen',
        '--config',
        join(corePath, 'deno.json'),
        '-o',
        join(directory, 'core.js'),
        entryPath
      ],
      stdout: 'null',
      stderr: 'piped'
    }).output()
    if (!success) throw new Error(new TextDecoder().decode(stderr))

    return {
      files: {
        '/mod.js': await Deno.readTextFile(join(directory, 'core.js')),
        '/worker.js': "export { toWorker as default } from './mod.js'\n"
      },
      exports: { '.': './mod.js', './worker': './worker.js' }
    }
  } finally {
    await Deno.remove(directory, { recursive: true })
  }
}

/**
 * Files of a project for {@link withStackProject}, in an app whose workspace
 * has the project and `@acme/gen-x` 0.1.0, which declares `@acme/gen-b`.
 */
export const workspaceMemberFiles = {
  '../../deno.json': JSON.stringify({ workspace: ['./.skmtc/api', './gens/gen-x'] }),
  '../../gens/gen-x/deno.json': JSON.stringify({
    name: '@acme/gen-x',
    version: '0.1.0',
    exports: './mod.ts'
  }),
  '../../gens/gen-x/mod.ts': [
    "export class Projection { static id = '@acme/gen-x'; static type = 'model' }",
    'export default {',
    "  id: '@acme/gen-x',",
    "  label: 'member-entry',",
    "  projections: [Projection, { id: '@acme/gen-b', type: 'model' }]",
    '}',
    ''
  ].join('\n')
}

export type StackProject = {
  projectName: string
  projectPath: string
  /** Opens the project as a new command does. */
  openRoot: () => Promise<SkmtcRoot>
  readJson: (path: string) => Promise<unknown>
}

type WithStackProjectArgs = {
  imports?: Record<string, string>
  workspace?: string[]
  /** The settings in `skmtc.config.json`. */
  settings?: Record<string, unknown>
  /** More files, by their path in the project. */
  files?: Record<string, string>
}

/**
 * Creates `.skmtc/api/` in a temp dir inside the home directory (where
 * `toRootPath` looks), and runs `fn` there. Its JSON files are indented
 * with tabs, so a test sees a command that writes them again.
 */
export const withStackProject = async (
  { imports = {}, workspace, settings = { basePath: 'src' }, files = {} }: WithStackProjectArgs,
  fn: (project: StackProject) => Promise<void>
): Promise<void> => {
  const tempRoot = await Deno.makeTempDir({ dir: homedir(), prefix: 'stack-project-' })
  const projectName = 'api'
  const projectPath = join(tempRoot, '.skmtc', projectName)
  const denoJson = {
    imports: {
      '@skmtc/core': 'jsr:@skmtc/core@0.1.0',
      '@skmtc/worker': 'jsr:@skmtc/worker@0.1.0',
      ...imports
    },
    ...(workspace === undefined ? {} : { workspace })
  }
  const allFiles = {
    'deno.json': JSON.stringify(denoJson, null, '\t'),
    '.settings/skmtc.config.json': JSON.stringify({ settings }, null, '\t'),
    ...files
  }

  const originalCwd = Deno.cwd()
  try {
    await Promise.all(
      Object.entries(allFiles).map(async ([path, contents]) => {
        await ensureDir(dirname(join(projectPath, path)))
        await Deno.writeTextFile(join(projectPath, path), contents)
      })
    )
    Deno.chdir(tempRoot)
    await fn({
      projectName,
      projectPath,
      openRoot: () => SkmtcRoot.open(new Manager()),
      readJson: async path => JSON.parse(await Deno.readTextFile(join(projectPath, path)))
    })
  } finally {
    Deno.chdir(originalCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
}

/** Every file in the project except the build's logs, by its path, with its contents. */
export const toProjectSnapshot = async (projectPath: string): Promise<Record<string, string>> => {
  const files: [string, string][] = []
  for await (const { path } of walk(projectPath, { includeDirs: false, skip: [/logs\.txt$/] })) {
    files.push([relative(projectPath, path), await Deno.readTextFile(path)])
  }
  return Object.fromEntries(files.sort(([left], [right]) => left.localeCompare(right)))
}
