import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { join } from '@std/path/join'
import { toFileUrl } from '@std/path/to-file-url'
import { installHeadless } from '@/lib/install-headless.ts'
import { bundleHeadless } from '@/lib/bundle-headless.ts'
import { StackReadError } from '@/lib/missing-generators.ts'
import { StackBuildError } from '@/lib/complete-stack.ts'
import { emptyDir } from '@std/fs/empty-dir'
import { withJsrRegistryServer } from '@/tests/mocks/jsr-registry-server.mock.ts'
import {
  toFixtureGenerator,
  toProjectSnapshot,
  toStackRegistry,
  withStackProject,
  workspaceMemberFiles
} from '@/tests/mocks/stack-registry.mock.ts'
import {
  genB,
  install,
  needsB,
  ranged,
  readBundledVersions
} from '@/tests/mocks/install-stack.mock.ts'

// Installs into an app that is a member of a workspace.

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
