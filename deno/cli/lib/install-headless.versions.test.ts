import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { installHeadless } from '@/lib/install-headless.ts'
import { bundleHeadless } from '@/lib/bundle-headless.ts'
import { spy } from '@std/testing/mock'
import { Jsr } from '@/lib/jsr.ts'
import { toCompletedStackLines, UnsettledStackError } from '@/lib/complete-stack.ts'
import { emptyDir } from '@std/fs/empty-dir'
import { withJsrRegistryServer } from '@/tests/mocks/jsr-registry-server.mock.ts'
import {
  toFixtureGenerator,
  toProjectSnapshot,
  toStackRegistry,
  withStackProject
} from '@/tests/mocks/stack-registry.mock.ts'
import {
  genB,
  install,
  needsB,
  ranged,
  readBundledVersions,
  readState
} from '@/tests/mocks/install-stack.mock.ts'

// Which version of a generator an install adds, keeps or replaces.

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
