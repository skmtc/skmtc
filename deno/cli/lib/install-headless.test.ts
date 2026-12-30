import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { installHeadless } from '@/lib/install-headless.ts'
import type { BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import { StackBuildError, toCompletedStackLines } from '@/lib/complete-stack.ts'
import type { InstallGeneratorsResult } from '@/lib/project.ts'
import { renderInstall } from '@/commands/install.tsx'
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'
import {
  type RegistryPackages,
  withJsrRegistryServer
} from '@/tests/mocks/jsr-registry-server.mock.ts'
import {
  toProjectSnapshot,
  toStackRegistry,
  withStackProject
} from '@/tests/mocks/stack-registry.mock.ts'
import { genB, install, needsB, readState, stubBundleFn } from '@/tests/mocks/install-stack.mock.ts'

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

/** These projects have no config, so the schema step is replaced. */
const noSchemaStep = () => Promise.resolve(undefined)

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
    bundleFn: stubBundleFn,
    syncConfigSchemaFn: noSchemaStep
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
    bundleFn: stubBundleFn,
    syncConfigSchemaFn: noSchemaStep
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

Deno.test('installHeadless - the schema step gets the project and the bundle that the install built', async () => {
  const project = createFakeProject('my-api')
  const root = createFakeRoot([project])
  const steps: string[] = []

  const result = await installHeadless({
    // deno-lint-ignore no-explicit-any
    skmtcRoot: root as any,
    projectName: 'my-api',
    generators: ['@skmtc/gen-zod'],
    bundleFn: stubBundleFn,
    syncConfigSchemaFn: args => {
      steps.push(`${args.project.name} ${args.bundlePath}`)
      return Promise.resolve({ type: 'updated', path: '/p/config.schema.json' })
    }
  })

  assertEquals(steps, [`my-api ${result.bundle.bundlePath}`])
  assertEquals(result.configSchema, { type: 'updated', path: '/p/config.schema.json' })
})
