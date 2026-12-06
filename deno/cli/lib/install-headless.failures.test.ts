import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { installHeadless } from '@/lib/install-headless.ts'
import { stub } from '@std/testing/mock'
import { Jsr } from '@/lib/jsr.ts'
import { StackReadError } from '@/lib/missing-generators.ts'
import { STACK_CONFIG_PREFIX } from '@/lib/stack-config-name.ts'
import { MissingGeneratorError } from '@/lib/complete-stack.ts'
import { Project } from '@/lib/project.ts'
import { generateWithWorker } from '@/lib/generate-worker.ts'
import { exists } from '@std/fs/exists'
import {
  type RegistryPackages,
  withJsrRegistryServer
} from '@/tests/mocks/jsr-registry-server.mock.ts'
import {
  toFixtureGenerator,
  toProjectSnapshot,
  toRealCore,
  toStackRegistry,
  withStackProject
} from '@/tests/mocks/stack-registry.mock.ts'
import { genB, install, needsB } from '@/tests/mocks/install-stack.mock.ts'

// Installs that fail part way, and what they leave behind; then an install that `generate` follows.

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

// An entry that never finishes loading: `missing-generators.test.ts`, with a short limit.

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
