import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { exists } from '@std/fs/exists'
import { join } from '@std/path/join'
import { renderClone } from '@/commands/clone.tsx'
import type { BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import { cloneHeadless, toCloneConflictText } from '@/lib/clone-headless.ts'
import { generateWithWorker } from '@/lib/generate-worker.ts'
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
        imports: {}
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
