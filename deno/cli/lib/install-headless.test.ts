import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { toFileUrl } from '@std/path/to-file-url'
import { installHeadless, type InstallHeadlessResult } from '@/lib/install-headless.ts'
import { bundleHeadless, type BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import { spy, stub } from '@std/testing/mock'
import { Jsr } from '@/lib/jsr.ts'
import { StackReadError } from '@/lib/missing-generators.ts'
import { STACK_CONFIG_PREFIX } from '@/lib/stack-config-name.ts'
import {
  MissingGeneratorError,
  StackBuildError,
  toCompletedStackLines,
  UnsettledStackError
} from '@/lib/complete-stack.ts'
import { Project } from '@/lib/project.ts'
import { generateWithWorker } from '@/lib/generate-worker.ts'
import type { InstallGeneratorsResult } from '@/lib/project.ts'
import { emptyDir } from '@std/fs/empty-dir'
import { exists } from '@std/fs/exists'
import { renderInstall } from '@/commands/install.tsx'
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'
import {
  type RegistryPackages,
  withJsrRegistryServer
} from '@/tests/mocks/jsr-registry-server.mock.ts'
import {
  type StackProject,
  toFixtureGenerator,
  toProjectSnapshot,
  toRealCore,
  toStackRegistry,
  withStackProject,
  workspaceMemberFiles
} from '@/tests/mocks/stack-registry.mock.ts'

/**
 * Stub for the post-install rebundle. The real `bundleHeadless` runs
 * `deno bundle` in a subprocess; these tests assert the install-side
 * behavior only, so the bundle step is dependency-injected out.
 */
const stubBundleFn = ({ projectName }: { projectName: string }): Promise<BundleHeadlessResult> =>
  Promise.resolve({
    type: 'bundled',
    projectName,
    bundlePath: `.skmtc/${projectName}/bundle.js`
  })

type InstallCall = { moduleName: string }

type InstallGeneratorsArgs = {
  moduleNames: string[]
  build: () => Promise<BundleHeadlessResult>
}

type FakeProject = {
  name: string
  installs: InstallCall[]
  /** How many installGenerators calls ran: one per command, so every core is checked before a write. */
  calls: number
  installGenerators: (
    args: InstallGeneratorsArgs
  ) => Promise<InstallGeneratorsResult<BundleHeadlessResult>>
}

const createFakeProject = (name: string): FakeProject => {
  const project: FakeProject = {
    name,
    installs: [],
    calls: 0,
    installGenerators: async ({ moduleNames, build }: InstallGeneratorsArgs) => {
      project.calls += 1
      project.installs.push(...moduleNames.map(moduleName => ({ moduleName })))
      return { added: [], stillSkipped: [], built: await build() }
    }
  }
  return project
}

type FakeRoot = {
  projects: FakeProject[]
  findProject: (name: string) => FakeProject
}

const createFakeRoot = (projects: FakeProject[]): FakeRoot => ({
  projects,
  findProject(name) {
    const project = projects.find(p => p.name === name)
    if (!project) throw new Error(`Project "${name}" not found`)
    return project
  }
})

Deno.test('installHeadless - installs each generator with jsr: prefix', async () => {
  const project = createFakeProject('my-api')
  const root = createFakeRoot([project])

  const result = await installHeadless({
    // deno-lint-ignore no-explicit-any
    skmtcRoot: root as any,
    projectName: 'my-api',
    generators: ['@skmtc/gen-zod', '@skmtc/gen-tanstack-query'],
    bundleFn: stubBundleFn
  })

  assertEquals(project.installs, [
    { moduleName: 'jsr:@skmtc/gen-zod' },
    { moduleName: 'jsr:@skmtc/gen-tanstack-query' }
  ])
  // One call for the whole command, not one per generator.
  assertEquals(project.calls, 1)
  assertEquals(result.projectName, 'my-api')
  assertEquals(result.installed, ['@skmtc/gen-zod', '@skmtc/gen-tanstack-query'])
})

Deno.test('installHeadless - preserves existing jsr: prefix instead of double-prefixing', async () => {
  const project = createFakeProject('my-api')
  const root = createFakeRoot([project])

  await installHeadless({
    // deno-lint-ignore no-explicit-any
    skmtcRoot: root as any,
    projectName: 'my-api',
    generators: ['jsr:@skmtc/gen-zod'],
    bundleFn: stubBundleFn
  })

  assertEquals(project.installs, [{ moduleName: 'jsr:@skmtc/gen-zod' }])
})

Deno.test('installHeadless - propagates findProject error when project does not exist', async () => {
  const root = createFakeRoot([])

  await assertRejects(
    () =>
      installHeadless({
        // deno-lint-ignore no-explicit-any
        skmtcRoot: root as any,
        projectName: 'missing',
        generators: ['@skmtc/gen-zod'],
        bundleFn: stubBundleFn
      }),
    Error,
    'Project "missing" not found'
  )
})

Deno.test('installHeadless - surfaces underlying install error instead of swallowing it', async () => {
  // Regression guard for the "install reports success but deno.json is
  // empty" bug — Project.installGenerators throws on failure so
  // installHeadless propagates it to the caller.
  const project = createFakeProject('my-api')
  project.installGenerators = () => Promise.reject(new Error('JSR returned 404'))
  const root = createFakeRoot([project])

  await assertRejects(
    () =>
      installHeadless({
        // deno-lint-ignore no-explicit-any
        skmtcRoot: root as any,
        projectName: 'my-api',
        generators: ['@skmtc/gen-zod'],
        bundleFn: stubBundleFn
      }),
    Error,
    'JSR returned 404'
  )
})

const needsB = { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0' } }
const genB = { id: '@acme/gen-b' }

/** Installs in a new command, with the build replaced. */
const install = async (
  { openRoot, projectName }: StackProject,
  generators: string[]
): Promise<InstallHeadlessResult> =>
  await installHeadless({
    skmtcRoot: await openRoot(),
    projectName,
    generators,
    bundleFn: stubBundleFn
  })

type InstalledState = {
  imports: Record<string, string>
  skip: unknown
}

/** What the two files on disk say. */
const readState = async ({ projectPath }: StackProject): Promise<InstalledState> => {
  const denoJson = JSON.parse(await Deno.readTextFile(join(projectPath, 'deno.json')))
  const config = JSON.parse(
    await Deno.readTextFile(join(projectPath, '.settings', 'skmtc.config.json'))
  )
  return { imports: denoJson.imports, skip: config.settings.skip }
}

Deno.test('install - adds a missing generator to deno.json and to settings.skip', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject({}, async project => {
      const result = await install(project, ['@acme/gen-a'])
      const { imports, skip } = await readState(project)

      assertEquals(imports['@acme/gen-b'], 'jsr:@acme/gen-b@0.1.0')
      assertEquals(skip, ['@acme/gen-b'])
      assertEquals(result.installed, ['@acme/gen-a'])
      assertEquals(result.stillSkipped, [])
      assertEquals(result.added, [
        {
          moduleName: '@acme/gen-b',
          version: '0.1.0',
          neededBy: [{ moduleName: '@acme/gen-a', resolved: ['0.1.0'] }],
          skipped: true
        }
      ])
      assertEquals(toCompletedStackLines(result), [
        'Added 1 generator(s) that other generators need, and put each in settings.skip:',
        '  - @acme/gen-b@0.1.0 (needed by @acme/gen-a)'
      ])
    })
  })
})

Deno.test('install - adds a generator that only an added generator declares', async () => {
  const registry = toStackRegistry([
    needsB,
    { ...genB, inserts: { '@other/gen-c': '^0.1.0' } },
    { id: '@other/gen-c' }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])
      const { imports, skip } = await readState(project)

      // gen-b is added to the skip list, and its declared projections are still read.
      assertEquals(imports['@other/gen-c'], 'jsr:@other/gen-c@0.1.0')
      assertEquals(skip, ['@acme/gen-b', '@other/gen-c'])
      assertEquals(
        added.map(({ moduleName, neededBy }) => [moduleName, neededBy[0].moduleName]),
        [
          ['@acme/gen-b', '@acme/gen-a'],
          ['@other/gen-c', '@acme/gen-b']
        ]
      )
    })
  })
})

Deno.test('install - reads the projections of a generator that settings.skip names whole', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB, { id: '@acme/gen-d' }]), async () => {
    await withStackProject(
      {
        imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' },
        settings: { skip: ['@acme/gen-a'] }
      },
      async project => {
        await install(project, ['@acme/gen-d'])

        assertEquals((await readState(project)).skip, ['@acme/gen-a', '@acme/gen-b'])
      }
    )
  })
})

Deno.test('install - a generator named in the same command is not put in settings.skip', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a', '@acme/gen-b'])
      const { imports, skip } = await readState(project)

      assertEquals(imports['@acme/gen-b'], 'jsr:@acme/gen-b@0.1.0')
      assertEquals(skip, undefined)
      assertEquals(added, [])
    })
  })
})

Deno.test('install - a published generator in the project keeps its version and its place', async () => {
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.2.0', '@acme/gen-c': '0.2.0' } },
    genB,
    { ...genB, version: '0.2.0' },
    { id: '@acme/gen-c' },
    { id: '@acme/gen-c', version: '0.2.0' }
  ])
  const imports = {
    '@acme/gen-b': 'jsr:@acme/gen-b@0.1.0',
    '@acme/gen-c': 'jsr:@acme/gen-c@0.1.0'
  }

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({ imports, settings: { skip: ['@acme/gen-c'] } }, async project => {
      const { added } = await install(project, ['@acme/gen-a'])
      const state = await readState(project)

      assertEquals(added, [])
      assertEquals(state.imports['@acme/gen-b'], 'jsr:@acme/gen-b@0.1.0')
      assertEquals(state.imports['@acme/gen-c'], 'jsr:@acme/gen-c@0.1.0')
      assertEquals(state.skip, ['@acme/gen-c'])
    })
  })
})

const localB = {
  imports: { '@acme/gen-b': './gen-b/mod.ts' },
  workspace: ['./gen-b'],
  files: {
    'gen-b/deno.json': JSON.stringify({
      name: '@acme/gen-b',
      version: '9.0.0',
      exports: './mod.ts',
      // Only the workspace member maps this name, so a read that leaves the workspace out fails.
      imports: { 'own-helper': './helper.ts' }
    }),
    'gen-b/helper.ts': "export const id = '@acme/gen-b'\n",
    'gen-b/mod.ts':
      "import { id } from 'own-helper'\nexport default { id, projections: [{ id, type: 'model' }] }\n"
  }
}

Deno.test('install - a local generator in the project keeps its path and its place', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject(localB, async project => {
      const { added } = await install(project, ['@acme/gen-a'])
      const { imports, skip } = await readState(project)

      assertEquals(added, [])
      assertEquals(imports['@acme/gen-b'], './gen-b/mod.ts')
      assertEquals(skip, undefined)
    })
  })
})

Deno.test('install - an update that declares one more generator adds it', async () => {
  const registry = toStackRegistry([
    { id: '@acme/gen-a' },
    { ...needsB, version: '0.2.0' },
    genB
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const before = await install(project, ['@acme/gen-a@0.1.0'])
      const after = await install(project, ['@acme/gen-a@0.2.0'])

      assertEquals(before.added, [])
      assertEquals(
        after.added.map(({ moduleName }) => moduleName),
        ['@acme/gen-b']
      )
      assertEquals((await readState(project)).skip, ['@acme/gen-b'])
    })
  })
})

Deno.test('install - settings.skip keeps its entries of each shape, and gets no duplicate', async () => {
  // Core's schema reads the `[]` of a model entry as `{}`, so a config that
  // is written from the parsed contents would lose it.
  const skip = [
    '@acme/gen-b',
    { '@acme/gen-x': { User: [] } },
    { '@acme/gen-x': { Pet: ['main'] } },
    { '@acme/gen-y': { '/pets': { get: [], post: ['main'] } } },
    { '@other/gen-c': { User: [] } }
  ]
  const registry = toStackRegistry([
    { ...needsB, inserts: { '@acme/gen-b': '0.1.0', '@other/gen-c': '0.1.0' } },
    genB,
    { id: '@other/gen-c' }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({ settings: { basePath: 'src', skip } }, async project => {
      const root = await project.openRoot()
      await installHeadless({
        skmtcRoot: root,
        projectName: project.projectName,
        generators: ['@acme/gen-a'],
        bundleFn: stubBundleFn
      })
      // gen-b is added and is in the list already. gen-c is there for one model only.
      assertEquals((await readState(project)).skip, [...skip, '@other/gen-c'])

      // A later command in the same process does not write the parsed contents.
      await root.manager.cleanup()
      assertEquals((await readState(project)).skip, [...skip, '@other/gen-c'])
    })
  })
})

Deno.test('install - adds to the deprecated client.json of a project that has one', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject({}, async project => {
      const settingsPath = join(project.projectPath, '.settings')
      await Deno.rename(
        join(settingsPath, 'skmtc.config.json'),
        join(settingsPath, 'client.json')
      )
      await install(project, ['@acme/gen-a'])

      assertEquals(await project.readJson('.settings/client.json'), {
        settings: { basePath: 'src', skip: ['@acme/gen-b'] }
      })
    })
  })
})

Deno.test('install - a generator that is imported but not declared is not added', async () => {
  const registry = toStackRegistry([
    { id: '@acme/gen-a', imports: { '@acme/gen-b': '0.1.0' } },
    genB
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])
      const { imports, skip } = await readState(project)

      assertEquals(added, [])
      assertEquals('@acme/gen-b' in imports, false)
      assertEquals(skip, undefined)
    })
  })
})

Deno.test('install - never removes from settings.skip, and says what is still skipped', async () => {
  await withJsrRegistryServer(toStackRegistry([genB]), async () => {
    await withStackProject({ settings: { skip: ['@acme/gen-b'] } }, async project => {
      const result = await install(project, ['@acme/gen-b@0.1.0'])

      assertEquals((await readState(project)).skip, ['@acme/gen-b'])
      assertEquals(result.stillSkipped, ['@acme/gen-b'])
      assertEquals(toCompletedStackLines(result), [
        'Still skipped: @acme/gen-b. To generate for every subject, remove it from settings.skip of "api".'
      ])
    })
  })
})

type FailureCase = {
  name: string
  registry: RegistryPackages
  exitCode: number
  errors: string[]
}

const failureCases: FailureCase[] = [
  {
    name: 'a declared generator that is not published',
    registry: toStackRegistry([{ id: '@acme/gen-a', declares: ['@acme/gen-b'] }]),
    exitCode: 1,
    errors: ['Could not add @acme/gen-b, which @acme/gen-a needs', 'no published version']
  },
  {
    name: 'an imported generator that is not published',
    registry: toStackRegistry([needsB]),
    exitCode: 1,
    errors: ['jsr:@acme/gen-b@0.1.0', 'JSR package not found', 'imported by @acme/gen-a@0.1.0']
  },
  {
    name: 'no version that fits',
    registry: toStackRegistry([
      { id: '@acme/gen-a', inserts: { '@acme/gen-b': '^9.0.0' } },
      genB
    ]),
    exitCode: 1,
    errors: ['jsr:@acme/gen-b@^9.0.0', 'Could not find version', 'imported by @acme/gen-a@0.1.0']
  },
  {
    name: 'a core conflict',
    registry: toStackRegistry([needsB, { ...genB, core: '^0.2.0' }]),
    exitCode: 2,
    errors: [
      '@skmtc/core conflict',
      '@acme/gen-b needs @skmtc/core ^0.2.0 (added because @acme/gen-a needs it)'
    ]
  },
  {
    name: 'a core conflict with a prerelease',
    registry: toStackRegistry([
      { id: '@acme/gen-a', inserts: { '@acme/gen-b': '1.0.0-rc.1' } },
      { ...genB, version: '1.0.0-rc.1', core: '^0.2.0' }
    ]),
    exitCode: 2,
    errors: [
      '@skmtc/core conflict',
      '@acme/gen-b needs @skmtc/core ^0.2.0 (added because @acme/gen-a needs it)'
    ]
  },
  {
    name: 'a package whose entry has another id',
    registry: toStackRegistry([needsB, { ...genB, entryId: '@acme/gen-other' }]),
    exitCode: 1,
    errors: [
      'Could not add @acme/gen-b, which @acme/gen-a needs',
      'the entry of the package jsr:@acme/gen-b@0.1.0 has another id'
    ]
  },
  {
    name: 'an id that is not the name of a generator package',
    registry: toStackRegistry([{ id: '@acme/gen-a', declares: ['@acme/types'] }]),
    exitCode: 1,
    errors: ['Could not add @acme/types, which @acme/gen-a needs', '@scope/gen-name']
  }
]

failureCases.forEach(({ name, registry, exitCode, errors }) => {
  // With a lock, and with none: neither may be written.
  ;[true, false].forEach(hasLock => {
    Deno.test(`install - ${name}, ${hasLock ? 'with' : 'without'} a deno.lock: fails and changes no file`, async () => {
      await withJsrRegistryServer(registry, async () => {
        const files: Record<string, string> = hasLock
          ? { 'deno.lock': '{\n\t"version": "5"\n}\n' }
          : {}
        await withStackProject({ files }, async ({ projectPath, projectName, openRoot }) => {
          const before = await toProjectSnapshot(projectPath)

          const captured = await withCapturedExit(async () => {
            await renderInstall({
              skmtcRoot: await openRoot(),
              projectName,
              generators: ['@acme/gen-a'],
              noInputFlag: true
            })
          })

          assertEquals(captured.exitCode, exitCode)
          assertEquals(captured.errors.length, 1)
          errors.forEach(error => assertStringIncludes(captured.errors[0], error))
          assertEquals(await toProjectSnapshot(projectPath), before)
        })
      })
    })
  })
})

Deno.test('install - a failed build puts back every file, and what the process holds', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject(
      { files: { 'bundle.js': 'earlier bundle\n', 'worker.ts': 'earlier worker\n' } },
      async ({ projectPath, projectName, openRoot, readJson }) => {
        const before = await toProjectSnapshot(projectPath)
        const skmtcRoot = await openRoot()

        await assertRejects(
          () =>
            installHeadless({
              skmtcRoot,
              projectName,
              generators: ['@acme/gen-a'],
              bundleFn: async () => {
                await Deno.writeTextFile(join(projectPath, 'deno.lock'), 'new lock')
                await Deno.writeTextFile(join(projectPath, 'worker.ts'), 'new worker')
                await Deno.writeTextFile(join(projectPath, 'bundle.js'), 'new bundle')
                await Deno.writeTextFile(
                  join(projectPath, '.settings', 'bundle-inputs.json'),
                  'new record'
                )
                throw new Error('build failed')
              }
            }),
          StackBuildError,
          // The message of a build can say to change the pins that were put back.
          "build failed\n\nThe project's files are as they were before this command"
        )
        assertEquals(await toProjectSnapshot(projectPath), before)

        // The terminal UI goes on with the same objects after a failure.
        const config = await Deno.readTextFile(join(projectPath, '.settings/skmtc.config.json'))
        await skmtcRoot.manager.cleanup()
        assertEquals(await readJson('deno.json'), JSON.parse(before['deno.json']))
        assertEquals(
          await Deno.readTextFile(join(projectPath, '.settings/skmtc.config.json')),
          config
        )
      }
    )
  })
})

/** The versions of a package whose code is in the project's `bundle.js`. */
const readBundledVersions = async (projectPath: string, packageName: string): Promise<string[]> => {
  const bundle = await Deno.readTextFile(join(projectPath, 'bundle.js'))
  // `deno bundle` names each module that it includes: `// deno:<url>`.
  const markers = bundle.matchAll(new RegExp(`^// .*/${packageName}/([^/]+)/`, 'gm'))
  return Array.from(new Set(Array.from(markers, ([, version]) => version))).sort()
}

const ranged = (id: string) => ({ id, inserts: { '@acme/gen-b': '^0.1.0' } })

Deno.test('install - adds the version that the lock resolves, and the bundle has one copy', async () => {
  const registry = toStackRegistry([ranged('@acme/gen-a'), genB, { id: '@acme/gen-d' }])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      { imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' } },
      async project => {
        // gen-b is missing here, as in a project that an older CLI made. The
        // build locks its range to 0.1.0, and 0.1.5 is published after that.
        await bundleHeadless({
          skmtcRoot: await project.openRoot(),
          projectName: project.projectName
        })
        registry['@acme/gen-b']['0.1.5'] = toFixtureGenerator({ ...genB, version: '0.1.5' })
        // Deno caches the list of versions. Without it, only the lock keeps 0.1.0.
        await emptyDir(Deno.env.get('DENO_DIR') ?? '')

        const { added } = await installHeadless({
          skmtcRoot: await project.openRoot(),
          projectName: project.projectName,
          generators: ['@acme/gen-d']
        })

        assertEquals(
          added.map(({ version }) => version),
          ['0.1.0']
        )
        assertEquals(await readBundledVersions(project.projectPath, '@acme/gen-b'), ['0.1.0'])
      }
    )
  })
})

Deno.test('install - adds the version its importer resolves, not the newest one', async () => {
  const registry = toStackRegistry([needsB, genB, { ...genB, version: '0.2.0' }])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      await installHeadless({
        skmtcRoot: await project.openRoot(),
        projectName: project.projectName,
        generators: ['@acme/gen-a']
      })

      assertEquals((await readState(project)).imports['@acme/gen-b'], 'jsr:@acme/gen-b@0.1.0')
      assertEquals(await readBundledVersions(project.projectPath, '@acme/gen-b'), ['0.1.0'])
    })
  })
})

Deno.test('install - the version a generator imports itself wins over one that its imports bring', async () => {
  // gen-c is not in the stack, so the gen-b that it imports is not the one gen-a inserts.
  const registry = toStackRegistry([
    { ...needsB, imports: { '@acme/gen-c': '0.1.0' } },
    { id: '@acme/gen-c', inserts: { '@acme/gen-b': '0.9.0' } },
    genB,
    { ...genB, version: '0.9.0' }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(added[0].version, '0.1.0')
      assertEquals(added[0].neededBy, [{ moduleName: '@acme/gen-a', resolved: ['0.1.0'] }])
    })
  })
})

Deno.test('install - different versions: adds the highest one and names the versions', async () => {
  // 0.9.0 is lower than 0.10.0, which a comparison of text gets wrong.
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.10.0' } },
    { id: '@acme/gen-d', inserts: { '@acme/gen-b': '0.9.0' } },
    { ...genB, version: '0.9.0' },
    { ...genB, version: '0.10.0' },
    { ...genB, version: '0.11.0' }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const result = await install(project, ['@acme/gen-d', '@acme/gen-a'])

      assertEquals((await readState(project)).imports['@acme/gen-b'], 'jsr:@acme/gen-b@0.10.0')
      assertEquals(result.added[0].neededBy, [
        { moduleName: '@acme/gen-d', resolved: ['0.9.0'] },
        { moduleName: '@acme/gen-a', resolved: ['0.10.0'] }
      ])
      assertStringIncludes(
        toCompletedStackLines(result).join('\n'),
        '@acme/gen-d resolves 0.9.0; @acme/gen-a resolves 0.10.0'
      )
    })
  })
})

Deno.test('install - does not add what only a lower version of an added generator needs', async () => {
  // gen-b 0.1.0 needs gen-d. A later read finds that gen-e resolves gen-b
  // 0.2.0, which does not. gen-d is on another core, so the core check must
  // not count it.
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0', '@acme/gen-c': '0.1.0' } },
    { ...genB, inserts: { '@acme/gen-d': '0.1.0' } },
    { ...genB, version: '0.2.0' },
    { id: '@acme/gen-c', inserts: { '@acme/gen-e': '0.1.0' } },
    { id: '@acme/gen-d', core: '^0.2.0', inserts: { '@acme/gen-f': '0.1.0' } },
    { id: '@acme/gen-e', inserts: { '@acme/gen-b': '0.2.0' } },
    // gen-d and gen-f need each other, which does not keep them.
    { id: '@acme/gen-f', declares: ['@acme/gen-d'] }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(
        added.map(({ moduleName, version }) => `${moduleName}@${version}`).sort(),
        ['@acme/gen-b@0.2.0', '@acme/gen-c@0.1.0', '@acme/gen-e@0.1.0']
      )
      assertEquals('@acme/gen-d' in (await readState(project)).imports, false)
    })
  })
})

Deno.test('install - does not keep a version that only a replaced version of another one resolves', async () => {
  // One read raises gen-b, only because of gen-c 0.1.0, and gen-c.
  const registry = toStackRegistry([
    {
      id: '@acme/gen-a',
      inserts: { '@acme/gen-b': '0.1.0', '@acme/gen-c': '0.1.0', '@acme/gen-d': '0.1.0' }
    },
    genB,
    { ...genB, version: '0.2.0' },
    { id: '@acme/gen-c', inserts: { '@acme/gen-b': '0.2.0' } },
    { id: '@acme/gen-c', version: '0.2.0' },
    { id: '@acme/gen-d', inserts: { '@acme/gen-c': '0.2.0' } }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      { imports: { '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0' } },
      async ({ projectName, projectPath, openRoot }) => {
        // gen-a imports gen-c 0.1.0, which imports gen-b 0.2.0. So the bundle
        // has both before the command adds anything, and no pin changes that.
        await bundleHeadless({ skmtcRoot: await openRoot(), projectName })
        const before = await readBundledVersions(projectPath, '@acme/gen-b')
        assertEquals(before, ['0.1.0', '0.2.0'])

        const { added } = await installHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@acme/gen-a']
        })

        assertEquals(
          added.map(({ moduleName, version }) => `${moduleName}@${version}`),
          ['@acme/gen-b@0.1.0', '@acme/gen-c@0.2.0', '@acme/gen-d@0.1.0']
        )
        assertEquals(added[0].neededBy, [{ moduleName: '@acme/gen-a', resolved: ['0.1.0'] }])
        assertEquals(await readBundledVersions(projectPath, '@acme/gen-b'), before)
      }
    )
  })
})

Deno.test('install - does not check a new generator that only a replaced version needs', async () => {
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-c': '0.1.0', '@acme/gen-d': '0.1.0' } },
    // Not published. The read that finds it also finds gen-c 0.2.0.
    { id: '@acme/gen-c', declares: ['@acme/gen-gone'] },
    { id: '@acme/gen-c', version: '0.2.0' },
    { id: '@acme/gen-d', inserts: { '@acme/gen-c': '0.2.0' } }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(
        added.map(({ moduleName, version }) => `${moduleName}@${version}`),
        ['@acme/gen-c@0.2.0', '@acme/gen-d@0.1.0']
      )
    })
  })
})

Deno.test('install - uses the newest version, read once, when only a replaced version resolved one', async () => {
  // gen-a imports none of them. gen-c 0.1.0, the newest one, resolves gen-b
  // 0.1.0. Then gen-d raises gen-c to 0.2.0, which does not, so no generator
  // resolves gen-b. The fixture registry's newest version is the last one.
  const registry = toStackRegistry([
    { id: '@acme/gen-a', declares: ['@acme/gen-b', '@acme/gen-c', '@acme/gen-d'] },
    genB,
    { ...genB, version: '0.3.0' },
    { id: '@acme/gen-c', version: '0.2.0' },
    { id: '@acme/gen-c', inserts: { '@acme/gen-b': '0.1.0' } },
    { id: '@acme/gen-d', inserts: { '@acme/gen-c': '0.2.0' } }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      using readMeta = spy(Jsr, 'readMeta')
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(
        added.map(({ moduleName, version }) => `${moduleName}@${version}`),
        ['@acme/gen-b@0.3.0', '@acme/gen-c@0.2.0', '@acme/gen-d@0.1.0']
      )
      assertEquals(
        readMeta.calls.map(({ args }) => args[0].packageName),
        ['gen-b', 'gen-c', 'gen-d']
      )
    })
  })
})

Deno.test('install - two generators that each raise the other: only one of them goes up', async () => {
  // Both at once would go up, and then both down again, without an end.
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0', '@acme/gen-c': '0.1.0' } },
    { ...genB, inserts: { '@acme/gen-c': '0.2.0' } },
    { ...genB, version: '0.2.0' },
    { id: '@acme/gen-c', inserts: { '@acme/gen-b': '0.2.0' } },
    { id: '@acme/gen-c', version: '0.2.0' }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(
        added.map(({ moduleName, version, neededBy }) => ({
          added: `${moduleName}@${version}`,
          neededBy: neededBy.map(each => each.moduleName)
        })),
        [
          { added: '@acme/gen-b@0.2.0', neededBy: ['@acme/gen-a', '@acme/gen-c'] },
          { added: '@acme/gen-c@0.1.0', neededBy: ['@acme/gen-a'] }
        ]
      )
    })
  })
})

Deno.test('install - versions that decide each other in a circle: fails, and a named version settles it', async () => {
  // gen-b 0.1.0 needs gen-c, which resolves gen-b 0.2.0, which does not need gen-c.
  const registry = toStackRegistry([
    needsB,
    { ...genB, inserts: { '@acme/gen-c': '0.1.0' } },
    { ...genB, version: '0.2.0' },
    { id: '@acme/gen-c', inserts: { '@acme/gen-b': '0.2.0' } }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const before = await toProjectSnapshot(project.projectPath)

      const error = await assertRejects(
        () => install(project, ['@acme/gen-a']),
        UnsettledStackError
      )
      assertStringIncludes(error.message, '@acme/gen-b@0.1.0')
      assertStringIncludes(error.message, '@acme/gen-b@0.2.0')
      assertEquals(await toProjectSnapshot(project.projectPath), before)

      const { added } = await install(project, ['@acme/gen-a', '@acme/gen-b@0.2.0'])
      assertEquals(added, [])
    })
  })
})

/** The app's workspace: the project, a package, and an import that only the root has. */
const workspaceFiles = {
  '../../deno.jsonc': `{
    // Deno reads a member's root in this form too.
    "workspace": { "members": ["./.skmtc/*", "./lib"] },
    "imports": { "helper": "./helper.ts" }
  }`,
  '../../helper.ts': "export const id = '@acme/gen-l'\n",
  '../../lib/deno.json': JSON.stringify({
    name: '@app/lib',
    version: '1.0.0',
    exports: { '.': './mod.ts', './sub': './sub.ts' },
    imports: { own: './sub.ts' }
  }),
  '../../lib/mod.ts': "export { sub as lib } from 'own'\n",
  '../../lib/sub.ts': 'export const sub = 1\n',
  'gen-l/mod.ts': [
    "import { id } from 'helper'",
    "import { lib } from '@app/lib'",
    "import { sub } from '@app/lib/sub'",
    'export default { id, lib, sub }',
    ''
  ].join('\n')
}

Deno.test('install - a member of a workspace gets what the root gives it, and its lock', async () => {
  const registry = toStackRegistry([
    ranged('@acme/gen-a'),
    genB,
    { id: '@acme/gen-d' }
  ])
  const imports = {
    '@acme/gen-l': './gen-l/mod.ts',
    '@acme/gen-a': 'jsr:@acme/gen-a@0.1.0'
  }

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({ imports, files: workspaceFiles }, async project => {
      const { projectName, projectPath, openRoot } = project
      await bundleHeadless({ skmtcRoot: await openRoot(), projectName })
      const rootLockPath = join(projectPath, '..', '..', 'deno.lock')
      const rootLock = await Deno.readTextFile(rootLockPath)
      registry['@acme/gen-b']['0.1.5'] = toFixtureGenerator({ ...genB, version: '0.1.5' })
      await emptyDir(Deno.env.get('DENO_DIR') ?? '')

      // The build writes the lock at the root, so that goes back too.
      await assertRejects(
        async () =>
          installHeadless({
            skmtcRoot: await openRoot(),
            projectName,
            generators: ['@acme/gen-d'],
            bundleFn: async () => {
              await Deno.writeTextFile(rootLockPath, 'new lock')
              throw new Error('build failed')
            }
          }),
        StackBuildError
      )
      assertEquals(await Deno.readTextFile(rootLockPath), rootLock)

      const { added } = await installHeadless({
        skmtcRoot: await openRoot(),
        projectName,
        generators: ['@acme/gen-d']
      })
      assertEquals(
        added.map(({ moduleName, version }) => `${moduleName}@${version}`),
        ['@acme/gen-b@0.1.0']
      )
      assertEquals(await readBundledVersions(projectPath, '@acme/gen-b'), ['0.1.0'])
    })
  })
})

// Deno builds the project with each of these above it.
const parentConfigs = [
  { name: 'an empty file', config: '' },
  { name: 'only a comment', config: '// nothing' },
  { name: 'a null import', config: '{"imports":{"off":null}}' },
  { name: 'a null import in scopes', config: '{"scopes":{"./old/":{"off":null}}}' },
  {
    name: 'a null export',
    config: '{"name":"@x/y","version":"1.0.0","exports":{".":"./m.ts","./i":null}}'
  },
  {
    name: 'a workspace root with null values',
    config:
      '{"workspace":["./.skmtc/api"],"name":"@x/y","version":"1.0.0",' +
      '"exports":{".":"./m.ts","./i":null},"imports":{"off":null},"scopes":{"./old/":{"off":null}}}'
  },
  {
    name: 'a workspace root with null fields',
    config: '{"workspace":["./.skmtc/api"],"imports":null,"scopes":null,"links":null}'
  }
]

parentConfigs.forEach(({ name, config }) => {
  Deno.test(`install - works with ${name} as the deno.json of the app`, async () => {
    await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
      await withStackProject({ files: { '../../deno.json': config } }, async project => {
        const { added } = await installHeadless({
          skmtcRoot: await project.openRoot(),
          projectName: project.projectName,
          generators: ['@acme/gen-a']
        })

        assertEquals(
          added.map(({ moduleName }) => moduleName),
          ['@acme/gen-b']
        )
      })
    })
  })
})

Deno.test('install - works with a npm link and a URL link in the workspace root', async () => {
  const files = {
    '../../npm-linked/package.json': '{"name":"npm-linked","version":"1.0.0"}',
    '../../linked/deno.json': '{"name":"@app/linked","version":"1.0.0","exports":"./mod.ts"}',
    '../../linked/mod.ts': "export const id = '@acme/gen-l'\n",
    'gen-l/mod.ts': "import { id } from 'jsr:@app/linked@1'\nexport default { id }\n"
  }

  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject(
      { imports: { '@acme/gen-l': './gen-l/mod.ts' }, files },
      async ({ projectName, projectPath, openRoot }) => {
        const app = join(projectPath, '..', '..')
        await Deno.writeTextFile(
          join(app, 'deno.json'),
          JSON.stringify({
            workspace: ['./.skmtc/api'],
            links: ['./npm-linked', toFileUrl(join(app, 'linked')).href],
            nodeModulesDir: 'auto'
          })
        )

        const { added } = await installHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@acme/gen-a']
        })
        assertEquals(
          added.map(({ moduleName }) => moduleName),
          ['@acme/gen-b']
        )
      }
    )
  })
})

Deno.test('install - keeps the locked version of what another workspace member imports', async () => {
  // Only the member imports gen-b. Its range is locked to 0.1.0.
  const registry = toStackRegistry([{ id: '@acme/gen-x' }, genB, { id: '@acme/gen-d' }])
  const files = {
    ...workspaceMemberFiles,
    '../../gens/gen-x/deno.json': JSON.stringify({
      name: '@acme/gen-x',
      version: '0.1.0',
      exports: './mod.ts',
      imports: { '@acme/gen-b': 'jsr:@acme/gen-b@^0.1.0' }
    }),
    '../../gens/gen-x/mod.ts': [
      "import { Projection } from '@acme/gen-b'",
      "export default { id: '@acme/gen-x', projections: [Projection] }",
      ''
    ].join('\n')
  }

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      { imports: { '@acme/gen-x': 'jsr:@acme/gen-x@0.1.0' }, files },
      async ({ projectName, projectPath, openRoot }) => {
        await bundleHeadless({ skmtcRoot: await openRoot(), projectName })
        registry['@acme/gen-b']['0.1.5'] = toFixtureGenerator({ ...genB, version: '0.1.5' })
        await emptyDir(Deno.env.get('DENO_DIR') ?? '')

        const { added } = await installHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@acme/gen-d']
        })

        assertEquals(
          added.map(({ moduleName, version }) => `${moduleName}@${version}`),
          ['@acme/gen-b@0.1.0']
        )
        assertEquals(await readBundledVersions(projectPath, '@acme/gen-b'), ['0.1.0'])
      }
    )
  })
})

Deno.test('install - a workspace root that is not valid: fails, names the file, and changes no file', async () => {
  await withJsrRegistryServer(toStackRegistry([{ id: '@acme/gen-d' }]), async () => {
    const files = { '../../deno.json': '{"workspace":["./.skmtc/api"],"imports":5}' }
    await withStackProject({ files }, async project => {
      const before = await toProjectSnapshot(project.projectPath)

      await assertRejects(
        () => install(project, ['@acme/gen-d']),
        StackReadError,
        `${join(project.projectPath, '..', '..', 'deno.json')} is not valid`
      )
      assertEquals(await toProjectSnapshot(project.projectPath), before)
    })
  })
})

Deno.test('install - reads the workspace member that the build uses for a jsr: import', async () => {
  // The published gen-x declares nothing. The member declares gen-b.
  // gen-user imports gen-x inside its own published source.
  const registry = toStackRegistry([
    { id: '@acme/gen-x' },
    genB,
    { id: '@acme/gen-d' },
    { id: '@acme/gen-user', inserts: { '@acme/gen-x': '^0.1.0' } }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject(
      {
        imports: {
          '@acme/gen-x': 'jsr:@acme/gen-x@0.1.0',
          '@acme/gen-user': 'jsr:@acme/gen-user@0.1.0'
        },
        files: workspaceMemberFiles
      },
      async ({ projectName, projectPath, openRoot }) => {
        const { added } = await installHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@acme/gen-d']
        })

        assertEquals(
          added.map(({ moduleName, neededBy }) => [moduleName, neededBy[0].moduleName]),
          [['@acme/gen-b', '@acme/gen-x']]
        )
        // The build has only the member, also for the import in gen-user.
        const bundle = await Deno.readTextFile(join(projectPath, 'bundle.js'))
        assertStringIncludes(bundle, 'member-entry')
        assertEquals(await readBundledVersions(projectPath, '@acme/gen-x'), [])
      }
    )
  })
})

Deno.test({
  name: 'install - a deno.json that cannot be written: fails and changes no file, with and without one to add',
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withJsrRegistryServer(
      toStackRegistry([needsB, genB, { id: '@acme/gen-d' }, { id: '@acme/gen-d', version: '0.2.0' }]),
      () =>
        withStackProject({ imports: { '@acme/gen-d': 'jsr:@acme/gen-d@0.1.0' } }, async project => {
          const { projectPath } = project
          const before = await toProjectSnapshot(projectPath)

          // The build is replaced, so only the write can fail, as in the terminal UI.
          await Deno.chmod(join(projectPath, 'deno.json'), 0o444)
          await assertRejects(() => install(project, ['@acme/gen-a']), Deno.errors.PermissionDenied)
          assertEquals(await toProjectSnapshot(projectPath), before)

          await assertRejects(
            () => install(project, ['@acme/gen-d@0.2.0']),
            Deno.errors.PermissionDenied
          )
          assertEquals(await toProjectSnapshot(projectPath), before)
        })
    )
})

Deno.test({
  name: 'install - when the files cannot be put back, the error does not say that they were',
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withJsrRegistryServer(toStackRegistry([needsB, genB]), () =>
      withStackProject({}, async ({ projectPath, projectName, openRoot }) => {
        try {
          const error = await assertRejects(
            async () =>
              installHeadless({
                skmtcRoot: await openRoot(),
                projectName,
                generators: ['@acme/gen-a'],
                bundleFn: async () => {
                  await Deno.chmod(projectPath, 0o555)
                  throw new Error('build failed')
                }
              }),
            Error,
            "build failed\n\nThe command could not put these of the project's files back"
          )
          assertEquals(error.message.includes('as they were before this command'), false)

          const copyPath = error.message.match(/^ {2}(.+) is .*deno\.json$/m)?.[1] ?? ''
          await Deno.remove(join(copyPath, '..'), { recursive: true })
        } finally {
          await Deno.chmod(projectPath, 0o755)
        }
      })
    )
})

const endlessEntries = [
  // The timer keeps the worker alive, so Deno does not end the wait itself.
  { name: 'never settles', code: 'setInterval(() => {}, 1000)\nawait new Promise(() => {})' },
  { name: 'has a loop without an end', code: 'while (true) {}' }
]

endlessEntries.forEach(({ name, code }) => {
  Deno.test(`install - an entry that ${name}: fails with the cause, and changes no file`, async () => {
    await withJsrRegistryServer(toStackRegistry([{ id: '@acme/gen-d' }]), async () => {
      await withStackProject(
        {
          imports: { '@acme/gen-a': './gen-a/mod.ts' },
          files: { 'gen-a/mod.ts': `${code}\nexport default { id: '@acme/gen-a' }\n` }
        },
        async project => {
          const before = await toProjectSnapshot(project.projectPath)

          const captured = await withCapturedExit(async () => {
            await renderInstall({
              skmtcRoot: await project.openRoot(),
              projectName: project.projectName,
              generators: ['@acme/gen-d'],
              noInputFlag: true
            })
          })

          assertEquals(captured.exitCode, 1)
          assertStringIncludes(captured.errors[0], 'did not finish loading in 10 seconds')
          assertStringIncludes(captured.errors[0], '@acme/gen-a')
          assertEquals(await toProjectSnapshot(project.projectPath), before)
        }
      )
    })
  })
})

Deno.test('install - a failure to clean up does not replace the cause', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB]), async () => {
    await withStackProject({}, async project => {
      const remove = Deno.remove
      const cannotRemove = (path: string | URL, options?: Deno.RemoveOptions) =>
        String(path).includes('skmtc-stack-')
          ? Promise.reject(new Deno.errors.PermissionDenied('cannot remove'))
          : remove(path, options)

      const removeStub = stub(Deno, 'remove', cannotRemove)
      try {
        // gen-b is not published, so the read fails, and then both removals do.
        await assertRejects(
          () => install(project, ['@acme/gen-a']),
          StackReadError,
          'jsr:@acme/gen-b@0.1.0'
        )
        const attempted = removeStub.calls.map(({ args }) => String(args[0]))
        assertEquals(attempted.filter(path => path.startsWith(project.projectPath)).length, 1)
        assertEquals(
          attempted.filter(
            path => path.includes('skmtc-stack-') && !path.startsWith(project.projectPath)
          ).length,
          1
        )
      } finally {
        const left = removeStub.calls
          .map(({ args }) => String(args[0]))
          .filter(path => path.includes('skmtc-stack-'))
        removeStub.restore()
        await Promise.all(left.map(path => Deno.remove(path, { recursive: true })))
      }
    })
  })
})

Deno.test('install - a temporary config that is already gone does not fail the command', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject({}, async project => {
      const remove = Deno.remove
      const removedPaths: string[] = []
      // Something else removes the config first, so the command's own removal finds nothing.
      const removeTwice = async (path: string | URL, options?: Deno.RemoveOptions) => {
        if (String(path).startsWith(join(project.projectPath, STACK_CONFIG_PREFIX))) {
          removedPaths.push(String(path))
          await remove(path, options)
        }
        await remove(path, options)
      }

      using _remove = stub(Deno, 'remove', removeTwice)
      const { added } = await install(project, ['@acme/gen-a'])

      assertEquals(
        added.map(({ moduleName }) => moduleName),
        ['@acme/gen-b']
      )
      assertEquals(removedPaths.length > 0, true)
    })
  })
})

Deno.test('install - a registry that does not answer is not a generator that is not published', async () => {
  const registry = toStackRegistry([{ id: '@acme/gen-a', declares: ['@acme/gen-b'] }, genB])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      using _readMeta = stub(Jsr, 'readMeta', () =>
        Promise.resolve({ type: 'failed' as const, reason: 'meta.json returned 503.' })
      )
      const error = await assertRejects(
        () => install(project, ['@acme/gen-a']),
        MissingGeneratorError,
        'Could not add @acme/gen-b, which @acme/gen-a needs'
      )

      assertStringIncludes(error.message, 'meta.json returned 503.')
      assertEquals(error.message.includes('no published version'), false)
    })
  })
})

Deno.test({
  name: 'install - a config that cannot be written: fails and changes no file',
  // `chmod` does not make a file read-only there.
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withJsrRegistryServer(toStackRegistry([needsB, genB]), () =>
      withStackProject({}, async project => {
        const { projectPath } = project
        const before = await toProjectSnapshot(projectPath)
        await Deno.chmod(join(projectPath, '.settings', 'skmtc.config.json'), 0o444)

        await assertRejects(() => install(project, ['@acme/gen-a']), Deno.errors.PermissionDenied)

        assertEquals(await toProjectSnapshot(projectPath), before)
      })
    )
})

Deno.test({
  name: 'install - a project folder that cannot be written: the error says so',
  ignore: Deno.build.os === 'windows',
  fn: () =>
    withJsrRegistryServer(toStackRegistry([needsB, genB]), () =>
      withStackProject({}, async project => {
        await Deno.chmod(project.projectPath, 0o555)
        try {
          await assertRejects(
            () => install(project, ['@acme/gen-a']),
            Deno.errors.PermissionDenied
          )
        } finally {
          await Deno.chmod(project.projectPath, 0o755)
        }
      })
    )
})

Deno.test('Project.create - skips only what its generators need, and a failure leaves no folder', async () => {
  // gen-a needs both, and comes first. gen-c is in the list, gen-b is not.
  const registry = toStackRegistry([
    { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0', '@acme/gen-c': '0.1.0' } },
    genB,
    { id: '@acme/gen-c' },
    { id: '@acme/gen-broken', declares: ['@acme/gen-missing'] }
  ])

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async ({ projectPath, openRoot }) => {
      const create = async (name: string, generators: string[]) =>
        await Project.create({
          name,
          basePath: 'src',
          generators,
          skmtcRoot: await openRoot(),
          availableGenerators: []
        })

      const { added } = await create('new-project', ['@acme/gen-a', '@acme/gen-c'])
      assertEquals(
        added.map(({ moduleName }) => moduleName),
        ['@acme/gen-b']
      )
      const newProjectPath = join(projectPath, '..', 'new-project')
      assertEquals(
        JSON.parse(
          await Deno.readTextFile(join(newProjectPath, '.settings', 'skmtc.config.json'))
        ),
        { settings: { basePath: 'src', skip: ['@acme/gen-b'] } }
      )

      await assertRejects(
        () => create('broken-project', ['@acme/gen-broken']),
        Error,
        'Could not add @acme/gen-missing'
      )
      assertEquals(await exists(join(projectPath, '..', 'broken-project')), false)
    })
  })
})

Deno.test('install - then generate runs, and the added generator takes no subject', async () => {
  const core = await toRealCore()
  const registry: RegistryPackages = {
    '@skmtc/core': { '0.99.0': core },
    '@acme/gen-a': { '0.1.0': toFixtureGenerator({ ...needsB, core: '^0.99.0' }) },
    '@acme/gen-b': { '0.1.0': toFixtureGenerator({ ...genB, core: '^0.99.0' }) }
  }
  const schemaContents = JSON.stringify({
    openapi: '3.0.0',
    info: { title: 'api', version: '1' },
    paths: {},
    components: { schemas: { User: { type: 'string' } } }
  })

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async project => {
      const { bundle } = await installHeadless({
        skmtcRoot: await project.openRoot(),
        projectName: project.projectName,
        generators: ['@acme/gen-a']
      })
      const installed = await project.openRoot()

      const { manifest } = await generateWithWorker({
        schemaContents,
        fileType: 'json',
        clientSettings: installed.findProject(project.projectName).clientJson.contents?.settings,
        bundlePath: bundle.bundlePath
      })

      assertEquals(manifest.parseIssues, [])
      const results = JSON.stringify(manifest.results)
      assertStringIncludes(results, '"@acme/gen-a":{"User":{"variant":{"main":"success"}}}')
      assertEquals(results.includes('"@acme/gen-b":{"User":{"variant":{"main":"success"}}}'), false)
    })
  })
})
