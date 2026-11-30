import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { renderClone } from '@/commands/clone.tsx'
import type { BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import { cloneHeadless, toCloneConflictText } from '@/lib/clone-headless.ts'
import { generateWithWorker } from '@/lib/generate-worker.ts'
import { ImportConflictError } from '@/lib/root-imports.ts'
import { CoreConflictError } from '@/lib/stack-core.ts'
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
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'

const needsB = { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0' } }
const genB = { id: '@acme/gen-b' }

/** A local copy of gen-a with an edit, and an entry that declares nothing. */
const editedClone = {
  imports: { '@acme/gen-a': './gen-a/mod.ts' },
  workspace: ['./gen-a'],
  files: {
    // The version that --force clones again. Deno loads a workspace folder
    // in place of the published package with the same version.
    'gen-a/deno.json': JSON.stringify({
      name: '@acme/gen-a',
      version: '0.1.0',
      exports: './mod.ts'
    }),
    'gen-a/mod.ts': "export default { id: '@acme/gen-a' }\n",
    'gen-a/src/Edited.ts': 'export const mine = 1\n'
  }
}

const stubBundleFn = ({ projectName }: { projectName: string }): Promise<BundleHeadlessResult> =>
  Promise.resolve({ type: 'bundled', projectName, bundlePath: 'bundle.js' })

Deno.test('clone - adds the missing generator as a package and skips it, and generate runs', async () => {
  const core = await toRealCore()
  const registry: RegistryPackages = {
    '@skmtc/core': { '0.99.0': core },
    '@acme/gen-a': { '0.1.0': toFixtureGenerator({ ...needsB, core: '^0.99.0' }) },
    '@acme/gen-b': {
      '0.1.0': toFixtureGenerator({ ...genB, core: '^0.99.0' }),
      // The clone must not move to the newest version.
      '0.2.0': toFixtureGenerator({ ...genB, version: '0.2.0', core: '^0.99.0' })
    }
  }

  await withJsrRegistryServer(registry, async () => {
    await withStackProject({}, async ({ projectPath, projectName, openRoot, readJson }) => {
      const result = await cloneHeadless({
        skmtcRoot: await openRoot(),
        projectName,
        generators: ['@acme/gen-a']
      })

      assertEquals(result.cloned, [{ moduleName: '@acme/gen-a', version: '0.1.0' }])
      assertEquals(result.added, [
        {
          moduleName: '@acme/gen-b',
          version: '0.1.0',
          neededBy: [{ moduleName: '@acme/gen-a', resolved: ['0.1.0'] }],
          skipped: true
        }
      ])
      assertEquals(await readJson('deno.json'), {
        imports: {
          '@skmtc/core': 'jsr:@skmtc/core@0.99.0',
          '@acme/gen-a': './gen-a/mod.ts',
          '@acme/gen-b': 'jsr:@acme/gen-b@0.1.0'
        },
        workspace: ['./gen-a']
      })
      assertEquals(await readJson('.settings/skmtc.config.json'), {
        settings: { basePath: 'src', skip: ['@acme/gen-b'] }
      })
      // The clone takes gen-b from the root, so the bundle has one copy.
      assertEquals(await readJson('gen-a/deno.json'), {
        name: '@acme/gen-a',
        version: '0.1.0',
        exports: './mod.ts',
        imports: {},
        skmtc: { imports: { '@skmtc/core': 'jsr:@skmtc/core@^0.99.0' } }
      })
      assertEquals(await exists(join(projectPath, 'gen-b')), false)

      const { manifest } = await generateWithWorker({
        schemaContents: JSON.stringify({
          openapi: '3.0.0',
          info: { title: 'api', version: '1' },
          paths: {}
        }),
        fileType: 'json',
        clientSettings: { skip: ['@acme/gen-b'] },
        bundlePath: result.bundle.bundlePath
      })
      assertEquals(manifest.parseIssues, [])
    })
  })
})

Deno.test('clone - reads the source from the generator registry, and puts its packages in the root deno.json', async () => {
  const core = await toRealCore()
  const published = toFixtureGenerator({
    id: '@skmtc/gen-a',
    inserts: { '@skmtc/gen-b': '0.1.0' },
    core: '^0.99.0'
  })
  // The registry serves source with bare imports. The first line is only in
  // the registry's copy, and the helper is a package that only it imports.
  const registrySource = [
    '// from the registry',
    "import { helper } from '@acme/helper'",
    published.files['/mod.ts']
      .replace("'jsr:@skmtc/core@^0.99.0'", "'@skmtc/core'")
      .replace("'jsr:@skmtc/gen-b@0.1.0'", "'@skmtc/gen-b'"),
    'export const used = helper'
  ].join('\n')
  const registry: RegistryPackages = {
    '@skmtc/core': { '0.99.0': core },
    '@skmtc/gen-a': { '0.1.0': published },
    '@skmtc/gen-b': { '0.1.0': toFixtureGenerator({ id: '@skmtc/gen-b', core: '^0.99.0' }) },
    '@acme/helper': { '1.0.0': 'export const helper = 1\n' }
  }
  const items = {
    'gen-a@0.1.0': {
      name: 'gen-a',
      type: 'registry:item',
      registryDependencies: ['@skmtc/gen-b@0.1.0'],
      meta: {
        skmtc: {
          id: '@skmtc/gen-a',
          version: '0.1.0',
          imports: {
            '@skmtc/core': 'jsr:@skmtc/core@^0.99.0',
            '@acme/helper': 'jsr:@acme/helper@1.0.0'
          }
        }
      },
      files: [
        {
          target: '~/gen-a/deno.json',
          content: JSON.stringify({ name: '@skmtc/gen-a', version: '0.1.0', exports: './mod.ts' })
        },
        { target: '~/gen-a/mod.ts', content: registrySource }
      ]
    }
  }

  await withJsrRegistryServer(
    registry,
    async () => {
      await withStackProject({}, async ({ projectPath, projectName, openRoot, readJson }) => {
        const result = await cloneHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@skmtc/gen-a']
        })

        assertEquals(result.cloned, [{ moduleName: '@skmtc/gen-a', version: '0.1.0' }])
        assertEquals(await Deno.readTextFile(join(projectPath, 'gen-a', 'mod.ts')), registrySource)
        // The helper is in the root, and gen-b is there as the package that
        // the stack needs. The clone keeps no import of its own.
        assertEquals(await readJson('deno.json'), {
          imports: {
            '@skmtc/core': 'jsr:@skmtc/core@0.99.0',
            '@skmtc/gen-a': './gen-a/mod.ts',
            '@skmtc/gen-b': 'jsr:@skmtc/gen-b@0.1.0',
            '@acme/helper': 'jsr:@acme/helper@1.0.0'
          },
          workspace: ['./gen-a']
        })
        // The record says what the clone needs. Deno does not read it.
        assertEquals(await readJson('gen-a/deno.json'), {
          name: '@skmtc/gen-a',
          version: '0.1.0',
          exports: './mod.ts',
          imports: {},
          skmtc: {
            imports: {
              '@skmtc/core': 'jsr:@skmtc/core@^0.99.0',
              '@acme/helper': 'jsr:@acme/helper@1.0.0'
            }
          }
        })
        assertEquals(await readJson('.settings/skmtc.config.json'), {
          settings: { basePath: 'src', skip: ['@skmtc/gen-b'] }
        })

        // The bundle that the command built runs: every import resolved.
        const { manifest } = await generateWithWorker({
          schemaContents: JSON.stringify({
            openapi: '3.0.0',
            info: { title: 'api', version: '1' },
            paths: {}
          }),
          fileType: 'json',
          clientSettings: { skip: ['@skmtc/gen-b'] },
          bundlePath: result.bundle.bundlePath
        })
        assertEquals(manifest.parseIssues, [])
      })
    },
    items
  )
})

Deno.test('clone - in a project that is a member of the app workspace, the project has the package, not the root', async () => {
  // Deno gives a member the imports of the workspace root, and the member's
  // own entry wins. The root has helper 1.0.0 for the app; the clone needs
  // 1.1.0, so the project gets its own entry and the app keeps its version.
  const core = await toRealCore()
  const registry: RegistryPackages = {
    '@skmtc/core': { '0.99.0': core },
    '@skmtc/gen-a': { '0.1.0': toFixtureGenerator({ id: '@skmtc/gen-a', core: '^0.99.0' }) },
    '@acme/helper': {
      '1.0.0': "export const helper = '1.0.0'\n",
      '1.1.0': "export const helper = '1.1.0'\n"
    }
  }
  const source = [
    "import { toModelEntry } from '@skmtc/core'",
    "import { helper } from '@acme/helper'",
    "export class Projection { static id = '@skmtc/gen-a'; static type = 'model'; static toExportPath() { return '' } }",
    // A side effect, so that the bundle keeps the import.
    "Reflect.set(globalThis, 'helperVersion', helper)",
    "export default toModelEntry({ id: '@skmtc/gen-a', projections: [Projection], transform() {} })",
    ''
  ].join('\n')
  const items = {
    'gen-a@0.1.0': {
      name: 'gen-a',
      meta: {
        skmtc: {
          id: '@skmtc/gen-a',
          version: '0.1.0',
          imports: { '@skmtc/core': 'jsr:@skmtc/core@^0.99.0', '@acme/helper': 'jsr:@acme/helper@1.1.0' }
        }
      },
      files: [
        {
          target: '~/gen-a/deno.json',
          content: JSON.stringify({ name: '@skmtc/gen-a', version: '0.1.0', exports: './mod.ts' })
        },
        { target: '~/gen-a/mod.ts', content: source }
      ]
    }
  }
  const appConfig = {
    workspace: ['./.skmtc/*'],
    imports: { '@acme/helper': 'jsr:@acme/helper@1.0.0' }
  }

  await withJsrRegistryServer(
    registry,
    async () => {
      await withStackProject(
        { files: { '../../deno.json': JSON.stringify(appConfig) } },
        async ({ projectPath, projectName, openRoot, readJson }) => {
          const result = await cloneHeadless({
            skmtcRoot: await openRoot(),
            projectName,
            generators: ['@skmtc/gen-a']
          })

          assertEquals(result.cloned, [{ moduleName: '@skmtc/gen-a', version: '0.1.0' }])
          assertEquals(await readJson('deno.json'), {
            imports: {
              '@skmtc/core': 'jsr:@skmtc/core@0.99.0',
              '@skmtc/gen-a': './gen-a/mod.ts',
              '@acme/helper': 'jsr:@acme/helper@1.1.0'
            },
            workspace: ['./gen-a']
          })
          // The app's own config is not the project's to change.
          assertEquals(JSON.parse(await Deno.readTextFile(join(projectPath, '..', '..', 'deno.json'))), appConfig)

          // The bundle has the version that the project names.
          const bundle = await Deno.readTextFile(join(projectPath, 'bundle.js'))
          assertStringIncludes(bundle, 'helper = "1.1.0"')
          assertEquals(bundle.includes('helper = "1.0.0"'), false)
        }
      )
    },
    items
  )
})

Deno.test('clone - a package that a local generator has at another version stops the command, and no file changes', async () => {
  // A clone of an earlier CLI kept its package pins. Deno gives a workspace
  // member its own entry before the root's, so the project would run two
  // versions of valibot.
  const registry = toStackRegistry([{ id: '@skmtc/gen-a' }])
  const items = {
    'gen-a@0.1.0': {
      name: 'gen-a',
      meta: {
        skmtc: {
          id: '@skmtc/gen-a',
          version: '0.1.0',
          imports: { '@skmtc/core': 'jsr:@skmtc/core@^0.1.0', valibot: 'npm:valibot@2.0.0' }
        }
      },
      files: [
        {
          target: '~/gen-a/deno.json',
          content: JSON.stringify({ name: '@skmtc/gen-a', version: '0.1.0', exports: './mod.ts' })
        },
        { target: '~/gen-a/mod.ts', content: 'export default {}\n' }
      ]
    }
  }

  await withJsrRegistryServer(
    registry,
    async () => {
      await withStackProject(
        {
          imports: { '@acme/gen-old': './gen-old/mod.ts', valibot: 'npm:valibot@2.0.0' },
          workspace: ['./gen-old'],
          files: {
            'gen-old/deno.json': JSON.stringify({
              name: '@acme/gen-old',
              version: '0.1.0',
              exports: './mod.ts',
              imports: { valibot: 'npm:valibot@1.5.0' }
            }),
            'gen-old/mod.ts': 'export default {}\n'
          }
        },
        async ({ projectPath, projectName, openRoot }) => {
          const before = await toProjectSnapshot(projectPath)

          const error = await assertRejects(
            async () =>
              await cloneHeadless({
                skmtcRoot: await openRoot(),
                projectName,
                generators: ['@skmtc/gen-a'],
                bundleFn: stubBundleFn
              }),
            ImportConflictError
          )

          assertStringIncludes(error.message, 'valibot: @acme/gen-old has npm:valibot@1.5.0')
          assertStringIncludes(error.message, 'valibot: @skmtc/gen-a has npm:valibot@2.0.0')
          assertEquals(await toProjectSnapshot(projectPath), before)
        }
      )
    },
    items
  )
})

Deno.test('clone - --force reads the published version, not the folder that it replaces', async () => {
  await withJsrRegistryServer(toStackRegistry([needsB, genB]), async () => {
    await withStackProject(editedClone, async ({ projectPath, projectName, openRoot }) => {
      const { added } = await cloneHeadless({
        skmtcRoot: await openRoot(),
        projectName,
        generators: ['@acme/gen-a'],
        force: true,
        bundleFn: stubBundleFn
      })

      assertEquals(
        added.map(({ moduleName }) => moduleName),
        ['@acme/gen-b']
      )
      assertEquals(await exists(join(projectPath, 'gen-a', 'src', 'Edited.ts')), false)
    })
  })
})

Deno.test('clone - a generator that settings.skip names whole is still skipped, and the result says so', async () => {
  await withJsrRegistryServer(toStackRegistry([genB]), async () => {
    await withStackProject(
      { settings: { skip: ['@acme/gen-b'] } },
      async ({ projectName, openRoot, readJson }) => {
        const { stillSkipped } = await cloneHeadless({
          skmtcRoot: await openRoot(),
          projectName,
          generators: ['@acme/gen-b'],
          bundleFn: stubBundleFn
        })

        assertEquals(stillSkipped, ['@acme/gen-b'])
        assertEquals(await readJson('.settings/skmtc.config.json'), {
          settings: { skip: ['@acme/gen-b'] }
        })
      }
    )
  })
})

Deno.test('clone - a missing generator that cannot be added: fails and changes no file', async () => {
  const cases = [
    {
      registry: toStackRegistry([{ id: '@acme/gen-a', declares: ['@acme/gen-b'] }]),
      exitCode: 1,
      error: 'Could not add @acme/gen-b, which @acme/gen-a needs'
    },
    {
      registry: toStackRegistry([
        { id: '@acme/gen-a', inserts: { '@acme/gen-b': '^9.0.0' } },
        genB
      ]),
      exitCode: 1,
      error: 'jsr:@acme/gen-b@^9.0.0'
    },
    {
      registry: toStackRegistry([needsB, { ...genB, core: '^0.2.0' }]),
      exitCode: 2,
      error: '@acme/gen-b needs @skmtc/core ^0.2.0 (added because @acme/gen-a needs it)'
    }
  ]

  for (const { registry, exitCode, error } of cases) {
    await withJsrRegistryServer(registry, async () => {
      await withStackProject(editedClone, async ({ projectPath, projectName, openRoot }) => {
        const before = await toProjectSnapshot(projectPath)

        const captured = await withCapturedExit(async () => {
          await renderClone({
            skmtcRoot: await openRoot(),
            projectName,
            generators: ['@acme/gen-a'],
            force: true,
            noInputFlag: true
          })
        })

        assertEquals(captured.exitCode, exitCode)
        assertStringIncludes(captured.errors.join('\n'), error)
        assertEquals(await toProjectSnapshot(projectPath), before)
      })
    })
  }
})

Deno.test('clone - a failed write puts back the clone before it too', async () => {
  const registry = toStackRegistry([needsB, genB, { id: '@acme/gen-d' }])

  await withJsrRegistryServer(registry, async () => {
    // A file where the folder of the second clone would go.
    await withStackProject(
      { files: { 'gen-d': 'not a folder' } },
      async ({ projectPath, projectName, openRoot }) => {
        const before = await toProjectSnapshot(projectPath)

        await assertRejects(async () =>
          cloneHeadless({
            skmtcRoot: await openRoot(),
            projectName,
            generators: ['@acme/gen-a', '@acme/gen-d'],
            bundleFn: stubBundleFn
          })
        )

        assertEquals(await toProjectSnapshot(projectPath), before)
        assertEquals(await exists(join(projectPath, 'gen-a')), false)
      }
    )
  })
})

Deno.test('clone - a failed build puts back the folder that --force replaced, and deletes a new one', async () => {
  await withJsrRegistryServer(
    toStackRegistry([needsB, genB, { id: '@acme/gen-d' }]),
    async () => {
      await withStackProject(editedClone, async ({ projectPath, projectName, openRoot }) => {
        const before = await toProjectSnapshot(projectPath)
        const skmtcRoot = await openRoot()

        await assertRejects(
          () =>
            cloneHeadless({
              skmtcRoot,
              projectName,
              generators: ['@acme/gen-a', '@acme/gen-d'],
              force: true,
              bundleFn: () => Promise.reject(new Error('build failed'))
            }),
          Error,
          'build failed'
        )
        assertEquals(await toProjectSnapshot(projectPath), before)
        assertEquals(await exists(join(projectPath, 'gen-d')), false)

        // The manager no longer has the deno.json of the new clones to write.
        await skmtcRoot.manager.cleanup()
        assertEquals(await exists(join(projectPath, 'gen-d')), false)
        assertEquals(
          await Deno.readTextFile(join(projectPath, 'gen-a', 'deno.json')),
          before[join('gen-a', 'deno.json')]
        )
      })
    }
  )
})

Deno.test('toCloneConflictText - names a local generator in the way, and a command that replaces it', () => {
  const text = toCloneConflictText({
    error: new CoreConflictError([
      {
        generatorId: '@skmtc/gen-typescript',
        range: '0.28.0',
        localPath: './gen-typescript'
      },
      { generatorId: '@skmtc/gen-zod', range: '^0.44.2' }
    ]),
    projectName: 'my-api',
    generators: ['@skmtc/gen-zod@0.4.6']
  })

  assertStringIncludes(
    text,
    '@skmtc/gen-typescript needs @skmtc/core 0.28.0 (local generator in ./gen-typescript)'
  )
  assertStringIncludes(
    text,
    'A local generator keeps the @skmtc/core its own deno.json names: @skmtc/gen-typescript.'
  )
  // A created generator has no published version, so replacing is only offered for a clone.
  assertStringIncludes(text, 'if it is a clone of a published generator')
  assertStringIncludes(text, 'this deletes its folder and its edits')
  // --force replaces the clone; --no-input because, in a terminal, the picker
  // cannot name a local generator.
  assertStringIncludes(
    text,
    '  skmtc clone my-api -g @skmtc/gen-zod@0.4.6 -g @skmtc/gen-typescript --force --no-input'
  )
  // --force replaces a clone; it never skips this check.
  assertEquals(text.includes('clone anyway'), false)
})

Deno.test('toCloneConflictText - only published generators: the conflict alone', () => {
  const error = new CoreConflictError([
    { generatorId: '@skmtc/gen-typescript', range: '^0.28.0' },
    { generatorId: '@skmtc/gen-zod', range: '^0.44.2' }
  ])

  assertEquals(
    toCloneConflictText({ error, projectName: 'my-api', generators: ['@skmtc/gen-zod'] }),
    error.message
  )
})
