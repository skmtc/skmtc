import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { exists } from '@std/fs/exists'
import { ImportConflictError } from '@/lib/root-imports.ts'
import { CoreConflictError, reconcileCorePin } from '@/lib/stack-core.ts'
import { Project } from '@/lib/project.ts'
import { join } from '@std/path/join'
import { ensureDir } from '@std/fs/ensure-dir'
import { homedir } from 'node:os'
import {
  AlreadyClonedError,
  cloneGenerators,
  FolderInUseError,
  Generator,
  reconcileScaffoldCore,
  toScaffoldCoreRange
} from '@/lib/generator.ts'
import { RootDenoJson } from '@/lib/root-deno-json.ts'
import { Manager } from '@/lib/manager.ts'

Deno.test('Generator.create - creates instance with correct properties', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  assertEquals(generator.projectName, 'my-project')
  assertEquals(generator.scopeName, '@skmtc')
  assertEquals(generator.packageName, 'test-generator')
  assertEquals(generator.version, '1.0.0')
})

Deno.test('Generator.fromName - creates instance from name components', () => {
  const generator = Generator.fromName({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '2.0.0'
  })

  assertEquals(generator.projectName, 'my-project')
  assertEquals(generator.scopeName, '@skmtc')
  assertEquals(generator.packageName, 'test-generator')
  assertEquals(generator.version, '2.0.0')
})

Deno.test('Generator.toModuleName - returns correct module name format', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const moduleName = generator.toModuleName()

  assertEquals(moduleName, '@skmtc/test-generator')
})

Deno.test('Generator.toModuleName - handles scope without @ prefix', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: 'skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const moduleName = generator.toModuleName()

  assertEquals(moduleName, 'skmtc/test-generator')
})

Deno.test('Generator.toFullName - returns full JSR reference with version', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.2.3'
  })

  const fullName = generator.toFullName()

  assertEquals(fullName, 'jsr:@skmtc/test-generator@1.2.3')
})

Deno.test('Generator.toPath - returns relative path when relative is true', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const path = generator.toPath({ relative: true })

  assertEquals(path, './test-generator')
})

Deno.test('Generator.toPath - returns absolute path when relative is false', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const path = generator.toPath({ relative: false })

  // Path should end with the package name and include .skmtc
  assertEquals(path.includes('.skmtc'), true)
  assertEquals(path.endsWith(join('my-project', 'test-generator')), true)
})

Deno.test('Generator.toModPath - returns relative mod.ts path when relative is true', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const modPath = generator.toModPath({ relative: true })

  assertEquals(modPath, './test-generator/mod.ts')
})

Deno.test('Generator.toModPath - returns absolute mod.ts path when relative is false', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-generator',
    version: '1.0.0'
  })

  const modPath = generator.toModPath({ relative: false })

  // Path should end with mod.ts and include package name
  assertEquals(modPath.endsWith('test-generator/mod.ts'), true)
  assertEquals(modPath.includes('.skmtc'), true)
})

Deno.test('Generator - handles hyphenated package names correctly', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'shadcn-ui',
    version: '1.0.0'
  })

  assertEquals(generator.toModuleName(), '@skmtc/shadcn-ui')
  assertEquals(generator.toPath({ relative: true }), './shadcn-ui')
  assertEquals(generator.toModPath({ relative: true }), './shadcn-ui/mod.ts')
})

Deno.test('Generator - handles different scopes correctly', () => {
  const generator = Generator.create({
    projectName: 'my-project',
    scopeName: '@custom-org',
    packageName: 'my-generator',
    version: '0.1.0'
  })

  assertEquals(generator.toModuleName(), '@custom-org/my-generator')
  assertEquals(generator.toFullName(), 'jsr:@custom-org/my-generator@0.1.0')
})

Deno.test('Generator - handles version strings with various formats', () => {
  const semverGen = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-gen',
    version: '1.2.3'
  })
  assertEquals(semverGen.toFullName(), 'jsr:@skmtc/test-gen@1.2.3')

  const majorMinor = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-gen',
    version: '2.0'
  })
  assertEquals(majorMinor.toFullName(), 'jsr:@skmtc/test-gen@2.0')

  const latest = Generator.create({
    projectName: 'my-project',
    scopeName: '@skmtc',
    packageName: 'test-gen',
    version: 'latest'
  })
  assertEquals(latest.toFullName(), 'jsr:@skmtc/test-gen@latest')
})

Deno.test('Generator - multiple generators in same project have different package names', () => {
  const gen1 = Generator.create({
    projectName: 'shared-project',
    scopeName: '@skmtc',
    packageName: 'generator-one',
    version: '1.0.0'
  })
  const gen2 = Generator.create({
    projectName: 'shared-project',
    scopeName: '@skmtc',
    packageName: 'generator-two',
    version: '1.0.0'
  })
  // Both should have same project but different paths
  assertEquals(gen1.projectName, gen2.projectName)
  assertEquals(gen1.toPath({ relative: true }) !== gen2.toPath({ relative: true }), true)
  assertEquals(gen1.toModuleName() !== gen2.toModuleName(), true)
})

/**
 * A published package as JSR serves it: its `deno.json` carries the
 * pins, while its source has each bare import resolved to a versioned
 * `jsr:` / `npm:` specifier — including the test file, which JSR leaves
 * out of the version's module graph.
 */
const publishedFiles: Record<string, string> = {
  '/deno.json': JSON.stringify({
    name: '@skmtc/gen-fixture',
    version: '0.2.8',
    exports: './mod.ts',
    imports: {
      '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
      '@skmtc/gen-zod': 'jsr:@skmtc/gen-zod@0.2.7',
      '@skmtc/gen-typescript': 'jsr:@skmtc/gen-typescript@0.2.7'
    }
  }),
  '/mod.ts': `export { QueryFn } from './src/QueryFn.ts'\n`,
  '/src/QueryFn.ts': [
    `import { capitalize } from 'jsr:@skmtc/core@0.29.0'`,
    `import type { OasOperationProjectionConstructorArgs } from 'jsr:@skmtc/core@0.29.0'`,
    `import { ZodProjection } from 'jsr:@skmtc/gen-zod@0.2.7'`,
    `import { TsProjection } from 'jsr:@skmtc/gen-typescript@0.2.7'`,
    `import { match } from 'npm:ts-pattern@^5.8.0'`,
    `import { join } from 'jsr:@std/path@1.0.8/join'`,
    `import { TanstackQueryBase } from './base.ts'`,
    "const emitted = `import { Hono } from 'jsr:@hono/hono@4.6.0'`"
  ].join('\n'),
  '/test/e2e.test.ts': [
    `import { assertStringIncludes } from 'jsr:@std/assert@^1.0.0'`,
    `import { capitalize } from 'jsr:@skmtc/core@0.29.0'`,
    `assertStringIncludes(capitalize('a'), \`import { b } from 'jsr:@skmtc/core@0.29.0'\`)`
  ].join('\n'),
  '/README.md': `import { capitalize } from 'jsr:@skmtc/core@0.29.0'\n`
}

/** A second published package on the same core as gen-fixture 0.2.8. */
const peerFiles: Record<string, string> = {
  '/deno.json': JSON.stringify({
    name: '@skmtc/gen-peer',
    version: '0.3.0',
    exports: './mod.ts',
    imports: {
      '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
      valibot: 'npm:valibot@1.5.0',
      unused: 'npm:unused@1.0.0',
      // Neither is a pin of a whole package.
      '@/': './src/',
      '@std/fmt/colors': 'jsr:@std/fmt@^1.0.0/colors'
    }
  }),
  // As JSR serves it. `unused` is a pin that no source file imports.
  '/mod.ts': [
    `import * as v from 'npm:valibot@1.5.0'`,
    `import { green } from 'jsr:@std/fmt@^1.0.0/colors'`,
    `import { local } from '@/local.ts'`,
    // In backticks: the rewrite to a bare specifier reads these too.
    'export const lazy = () => import(`npm:tiny-invariant@^1.3.3`)',
    `export const peer = [v, green, local]`,
    ''
  ].join('\n')
}

/** gen-zod, which gen-fixture's published deno.json imports, on the same core. */
const zodFiles: Record<string, string> = {
  '/deno.json': JSON.stringify({
    name: '@skmtc/gen-zod',
    version: '0.2.7',
    exports: './mod.ts',
    imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0' }
  }),
  '/mod.ts': `export const zod = 'zod'\n`
}

const fixturePackages: Record<string, { version: string; files: Record<string, string> }> = {
  'gen-fixture': { version: '0.2.8', files: publishedFiles },
  'gen-peer': { version: '0.3.0', files: peerFiles },
  'gen-zod': { version: '0.2.7', files: zodFiles },
  // A lang package on core 0.28.0: it gives the core of a generator that names none.
  'lang-old': {
    version: '1.0.0',
    files: {
      '/deno.json': JSON.stringify({
        name: '@skmtc/lang-old',
        version: '1.0.0',
        exports: './mod.ts',
        imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0' }
      })
    }
  }
}

const notFound = () => new Response('not found', { status: 404 })

const toFixtureResponse = (url: string): Response => {
  const path = new URL(url).pathname.replace(/\/+/g, '/')
  const found = path.match(/\/@skmtc\/([^/]+)\/(.+)$/)

  if (found === null) {
    return notFound()
  }

  const [, name, rest] = found
  const fixture = fixturePackages[name]

  if (fixture === undefined) {
    return notFound()
  }

  if (rest === 'meta.json') {
    return Response.json({
      scope: 'skmtc',
      name,
      latest: fixture.version,
      versions: { [fixture.version]: {} }
    })
  }

  if (rest === `${fixture.version}_meta.json`) {
    const manifest = Object.fromEntries(
      Object.keys(fixture.files).map(key => [key, { size: 0, checksum: '' }])
    )
    return Response.json({ manifest })
  }

  const file = rest.startsWith(`${fixture.version}/`)
    ? fixture.files[rest.slice(fixture.version.length)]
    : undefined

  return file === undefined ? notFound() : new Response(file)
}

Deno.test('Generator.clone - rewrites versioned imports to bare specifiers', async () => {
  const tempRoot = await Deno.makeTempDir({ prefix: 'skmtc-clone-', dir: homedir() })
  const prevCwd = Deno.cwd()
  const originalFetch = globalThis.fetch

  try {
    const projectName = 'clone-test'
    const projectPath = join(tempRoot, '.skmtc', projectName)
    await ensureDir(projectPath)
    // The project pins a different core patch, and an earlier clone of
    // gen-typescript. It has no gen-zod.
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify({
        imports: {
          '@skmtc/core': 'jsr:@skmtc/core@0.29.1',
          '@skmtc/gen-typescript': './gen-typescript/mod.ts'
        }
      })
    )

    Deno.chdir(tempRoot)
    globalThis.fetch = (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : input.toString()
      return Promise.resolve(toFixtureResponse(url))
    }

    const manager = new Manager()
    const denoJson = await RootDenoJson.open(projectName, manager)
    const generator = Generator.create({
      projectName,
      scopeName: '@skmtc',
      packageName: 'gen-fixture',
      version: '0.2.8'
    })

    await generator.clone({ denoJson, manager, force: true })
    await manager.cleanup()

    const clonePath = join(projectPath, 'gen-fixture')

    assertEquals(
      await Deno.readTextFile(join(clonePath, 'src', 'QueryFn.ts')),
      [
        `import { capitalize } from '@skmtc/core'`,
        `import type { OasOperationProjectionConstructorArgs } from '@skmtc/core'`,
        `import { ZodProjection } from '@skmtc/gen-zod'`,
        `import { TsProjection } from '@skmtc/gen-typescript'`,
        `import { match } from 'ts-pattern'`,
        `import { join } from '@std/path/join'`,
        `import { TanstackQueryBase } from './base.ts'`,
        "const emitted = `import { Hono } from 'jsr:@hono/hono@4.6.0'`"
      ].join('\n')
    )

    // Test files outside the module graph are rewritten too; a string
    // holding import text is not.
    assertEquals(
      await Deno.readTextFile(join(clonePath, 'test', 'e2e.test.ts')),
      [
        `import { assertStringIncludes } from '@std/assert'`,
        `import { capitalize } from '@skmtc/core'`,
        `assertStringIncludes(capitalize('a'), \`import { b } from 'jsr:@skmtc/core@0.29.0'\`)`
      ].join('\n')
    )

    // Only source files are rewritten.
    assertEquals(
      await Deno.readTextFile(join(clonePath, 'README.md')),
      publishedFiles['/README.md']
    )

    // The clone keeps only the generator it imports that the root does not
    // have: gen-zod is not in the stack. Every package goes to the root.
    const cloneDenoJson = JSON.parse(await Deno.readTextFile(join(clonePath, 'deno.json')))
    assertEquals(cloneDenoJson.imports, { '@skmtc/gen-zod': 'jsr:@skmtc/gen-zod@0.2.7' })

    // The root gains the clone and every package it imports, with a pin for
    // each bare name the published imports didn't name. The core moves to the
    // one the clone pins: --force plans the core too, it only stops a
    // conflict from refusing.
    const rootDenoJson = JSON.parse(await Deno.readTextFile(join(projectPath, 'deno.json')))
    assertEquals(rootDenoJson.imports, {
      '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
      '@skmtc/gen-typescript': './gen-typescript/mod.ts',
      '@std/assert': 'jsr:@std/assert@^1.0.0',
      '@std/path': 'jsr:@std/path@1.0.8',
      'ts-pattern': 'npm:ts-pattern@^5.8.0',
      '@skmtc/gen-fixture': './gen-fixture/mod.ts'
    })
  } finally {
    globalThis.fetch = originalFetch
    Deno.chdir(prevCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
})

type CloneProjectArgs = {
  imports: Record<string, string>
  workspace?: string[]
  /** Extra files inside the project folder, by path relative to it. */
  files?: Record<string, string>
}

type CloneProject = {
  projectPath: string
  denoJson: RootDenoJson
  manager: Manager
  generator: Generator
}

/** A project in a temp root, with fetch answering for the gen-fixture package. */
const withCloneProject = async ({ imports, workspace, files = {} }: CloneProjectArgs, fn: (project: CloneProject) => Promise<void>) => {
  const tempRoot = await Deno.makeTempDir({ prefix: 'skmtc-clone-', dir: homedir() })
  const prevCwd = Deno.cwd()
  const originalFetch = globalThis.fetch

  try {
    const projectName = 'clone-test'
    const projectPath = join(tempRoot, '.skmtc', projectName)
    await ensureDir(projectPath)
    await Deno.writeTextFile(
      join(projectPath, 'deno.json'),
      JSON.stringify(workspace === undefined ? { imports } : { imports, workspace })
    )

    for (const [path, content] of Object.entries(files)) {
      await ensureDir(join(projectPath, path, '..'))
      await Deno.writeTextFile(join(projectPath, path), content)
    }

    Deno.chdir(tempRoot)
    globalThis.fetch = (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : input.toString()
      return Promise.resolve(toFixtureResponse(url))
    }

    const manager = new Manager()
    const denoJson = await RootDenoJson.open(projectName, manager)
    const generator = Generator.create({ projectName, scopeName: '@skmtc', packageName: 'gen-fixture', version: '0.2.8' })

    await fn({ projectPath, denoJson, manager, generator })
  } finally {
    globalThis.fetch = originalFetch
    Deno.chdir(prevCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
}

Deno.test('Generator.clone - pins the core the cloned version needs', async () => {
  // gen-fixture 0.2.8 pins core 0.29.0 exactly; nothing else in the
  // project names a core, so the project moves from 0.29.1 to 0.29.0.
  await withCloneProject(
    { imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.1', '@skmtc/gen-typescript': './gen-typescript/mod.ts' } },
    async ({ denoJson, manager, generator }) => {
      await generator.clone({ denoJson, manager })

      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.29.0')
      await manager.cleanup()
    }
  )
})

Deno.test('Generator.clone - refuses a version on another core and writes no files', async () => {
  // The local gen-typescript is on core 0.28.0 exactly; gen-fixture needs
  // 0.29.0. One bundle holds one core, so the clone stops.
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0', '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: {
        'gen-typescript/deno.json': JSON.stringify({ imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0' } })
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const error = await assertRejects(() => generator.clone({ denoJson, manager }), CoreConflictError)

      assertEquals(
        error.requirements.map(({ generatorId }) => generatorId).sort(),
        ['@skmtc/gen-fixture', '@skmtc/gen-typescript']
      )
      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.28.0')
      // The download stayed in memory: no clone folder exists.
      assertEquals(await exists(join(projectPath, 'gen-fixture')), false)
      await manager.cleanup()
    }
  )
})

/** A clone that this CLI made: no pins in `imports`, and what it needs in its record. */
const cloneWithRecord = (recorded: Record<string, string>) =>
  JSON.stringify({
    name: '@skmtc/gen-typescript',
    version: '0.2.7',
    exports: './mod.ts',
    imports: {},
    skmtc: { imports: recorded }
  })

Deno.test('Generator.clone - a clone that stays counts in the core check through its record', async () => {
  // Its lang pin is in the record and not in `imports`, because the root has
  // the package. Without the record, the clone would name no core, and the
  // project would move to 0.29.0 under it.
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0', '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: {
        'gen-typescript/deno.json': cloneWithRecord({ '@skmtc/lang-old': 'jsr:@skmtc/lang-old@1.0.0' })
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const error = await assertRejects(() => generator.clone({ denoJson, manager }), CoreConflictError)

      assertEquals(
        error.requirements.map(({ generatorId, range }) => `${generatorId} ${range}`).sort(),
        ['@skmtc/gen-fixture 0.29.0', '@skmtc/gen-typescript 0.28.0']
      )
      assertEquals(await exists(join(projectPath, 'gen-fixture')), false)
      await manager.cleanup()
    }
  )
})

Deno.test('Generator.clone - a clone that names no lang package counts in the core check through its record', async () => {
  // The record has the core of the published version, as its minor.
  const onCoreMinor = (minor: string) =>
    cloneWithRecord({ '@skmtc/core': `jsr:@skmtc/core@^${minor}` })

  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.3', '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: { 'gen-typescript/deno.json': onCoreMinor('0.28.0') }
    },
    async ({ denoJson, manager, generator }) => {
      const error = await assertRejects(() => generator.clone({ denoJson, manager }), CoreConflictError)

      assertEquals(
        error.requirements.map(({ generatorId, range }) => `${generatorId} ${range}`).sort(),
        ['@skmtc/gen-fixture 0.29.0', '@skmtc/gen-typescript ^0.28.0']
      )
      await manager.cleanup()
    }
  )

  // A later patch of the same minor is not a conflict: the clone that stays
  // keeps its edits, and the project moves to the patch that the new one needs.
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.3', '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: { 'gen-typescript/deno.json': onCoreMinor('0.29.0') }
    },
    async ({ denoJson, manager, generator }) => {
      await generator.clone({ denoJson, manager })

      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.29.0')
      await manager.cleanup()
    }
  )
})

Deno.test('cloneGenerators - a root pin that moves is named on stderr', async () => {
  // The root's own pin does not count, so the command can replace it. A
  // generator with no pin of its own can depend on the old one.
  const originalError = console.error
  const lines: string[] = []
  console.error = (...args: unknown[]) => lines.push(args.join(' '))

  try {
    await withCloneProject(
      { imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0', valibot: 'npm:valibot@2.0.0' } },
      async ({ denoJson, manager }) => {
        await cloneGenerators({ generators: [toPeer()], denoJson, manager })

        assertEquals(denoJson.contents.imports?.valibot, 'npm:valibot@1.5.0')
        await manager.cleanup()
      }
    )
  } finally {
    console.error = originalError
  }

  assertEquals(lines, ["The project's deno.json: valibot moves from npm:valibot@2.0.0 to npm:valibot@1.5.0."])
})

Deno.test('cloneGenerators - a clone that stays counts for a package through its record', async () => {
  // gen-typescript was cloned on valibot 2.0.0, which is in the root. gen-peer
  // needs 1.5.0. Without the record, the root would move to 1.5.0 with no message.
  await withCloneProject(
    {
      imports: {
        '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
        '@skmtc/gen-typescript': './gen-typescript/mod.ts',
        valibot: 'npm:valibot@2.0.0'
      },
      files: { 'gen-typescript/deno.json': cloneWithRecord({ valibot: 'npm:valibot@2.0.0' }) }
    },
    async ({ projectPath, denoJson, manager }) => {
      const error = await assertRejects(
        () => cloneGenerators({ generators: [toPeer()], denoJson, manager }),
        ImportConflictError
      )

      assertStringIncludes(error.message, 'valibot: @skmtc/gen-typescript has npm:valibot@2.0.0')
      assertStringIncludes(error.message, 'valibot: @skmtc/gen-peer has npm:valibot@1.5.0')
      assertEquals(denoJson.contents.imports?.valibot, 'npm:valibot@2.0.0')
      assertEquals(await exists(join(projectPath, 'gen-peer')), false)
      await manager.cleanup()
    }
  )
})

Deno.test('cloneGenerators - a clone that --force replaces does not count through its old record', async () => {
  // The record is of the version that the command deletes.
  await withCloneProject(
    {
      imports: {
        '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
        '@skmtc/gen-peer': './gen-peer/mod.ts',
        valibot: 'npm:valibot@2.0.0'
      },
      workspace: ['./gen-peer'],
      files: {
        'gen-peer/deno.json': JSON.stringify({
          name: '@skmtc/gen-peer',
          version: '0.2.0',
          exports: './mod.ts',
          imports: {},
          skmtc: { imports: { valibot: 'npm:valibot@2.0.0' } }
        })
      }
    },
    async ({ denoJson, manager }) => {
      await cloneGenerators({ generators: [toPeer()], denoJson, manager, force: true })

      assertEquals(denoJson.contents.imports?.valibot, 'npm:valibot@1.5.0')
      await manager.cleanup()
    }
  )
})

// The scaffold is written for the core minor of this CLI, which moves with
// each release. The tests read it and do not name a version of their own.
const scaffoldRange = toScaffoldCoreRange() ?? ''
const scaffoldCore = scaffoldRange.slice(1)
/** A core of an older minor: before version 1, another minor is a breaking change. */
const OLDER_CORE = '0.1.0'

Deno.test('toScaffoldCoreRange - is a caret range on the core minor of the CLI', () => {
  // `^0.61.0` stops at 0.62.0, so it holds the minor and lets a patch in.
  assertEquals(/^\^\d+\.\d+\.0$/.test(scaffoldRange), true)
})

Deno.test('reconcileScaffoldCore - a project whose generator needs another core minor cannot take the scaffold', async () => {
  // The local gen-typescript is on an older core exactly, and one project
  // runs one core, so `skmtc create` stops before it writes a file.
  await withCloneProject(
    {
      imports: { '@skmtc/core': `jsr:@skmtc/core@${OLDER_CORE}`, '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: {
        'gen-typescript/deno.json': JSON.stringify({ imports: { '@skmtc/core': `jsr:@skmtc/core@${OLDER_CORE}` } })
      }
    },
    async ({ denoJson, manager }) => {
      const error = await assertRejects(
        () => reconcileScaffoldCore({ denoJson, generatorId: '@local/gen-new' }),
        CoreConflictError
      )

      assertEquals(
        error.requirements.map(({ generatorId }) => generatorId).sort(),
        ['@local/gen-new', '@skmtc/gen-typescript']
      )
      assertStringIncludes(error.message, `@local/gen-new needs @skmtc/core ${scaffoldRange}`)
      assertEquals(denoJson.contents.imports?.['@skmtc/core'], `jsr:@skmtc/core@${OLDER_CORE}`)
      await manager.cleanup()
    }
  )
})

Deno.test('reconcileScaffoldCore - a project with no generator on another core moves to the core of the scaffold', async () => {
  await withCloneProject(
    { imports: { '@skmtc/core': `jsr:@skmtc/core@${OLDER_CORE}` } },
    async ({ denoJson, manager }) => {
      await reconcileScaffoldCore({ denoJson, generatorId: '@local/gen-new' })

      assertEquals(denoJson.contents.imports?.['@skmtc/core'], `jsr:@skmtc/core@${scaffoldCore}`)
      await manager.cleanup()
    }
  )
})

Deno.test('reconcileScaffoldCore - a project on a later patch of the same core minor keeps its pin', async () => {
  const laterPatch = scaffoldCore.replace(/\.0$/, '.7')

  await withCloneProject(
    { imports: { '@skmtc/core': `jsr:@skmtc/core@${laterPatch}` } },
    async ({ denoJson, manager }) => {
      await reconcileScaffoldCore({ denoJson, generatorId: '@local/gen-new' })

      assertEquals(denoJson.contents.imports?.['@skmtc/core'], `jsr:@skmtc/core@${laterPatch}`)
      await manager.cleanup()
    }
  )
})

const createScaffold = async (manager: Manager) => {
  const project = await Project.open('clone-test', manager)
  const generator = Generator.create({
    projectName: 'clone-test',
    scopeName: '@local',
    packageName: 'gen-new',
    version: '0.0.1'
  })

  await generator.add({ project, generatorType: 'model' })

  return project
}

Deno.test('Generator.add - a later command cannot move the project to a core that the scaffold does not run on', async () => {
  // The trap: the check before `create` is gone when the command ends. Only
  // a range in the scaffold's own deno.json is there for the next command.
  await withCloneProject(
    { imports: { '@skmtc/core': `jsr:@skmtc/core@${scaffoldCore}` } },
    async ({ projectPath, manager }) => {
      const { rootDenoJson } = await createScaffold(manager)

      const written = JSON.parse(await Deno.readTextFile(join(projectPath, 'gen-new', 'deno.json')))
      assertEquals(written.imports, { '@skmtc/core': `jsr:@skmtc/core@${scaffoldRange}` })

      const error = await assertRejects(
        () =>
          reconcileCorePin({
            denoJson: rootDenoJson,
            adding: [{ generatorId: '@skmtc/gen-older', range: OLDER_CORE }]
          }),
        CoreConflictError
      )

      assertStringIncludes(error.message, `@local/gen-new needs @skmtc/core ${scaffoldRange}`)
      assertEquals(rootDenoJson.contents.imports?.['@skmtc/core'], `jsr:@skmtc/core@${scaffoldCore}`)
      await manager.cleanup()
    }
  )
})

Deno.test('Generator.add - a project on a local core gets a scaffold with no core range', async () => {
  // A JSR range beside a local core would put two cores in the bundle.
  await withCloneProject(
    { imports: { '@skmtc/core': '../../core/mod.ts' } },
    async ({ projectPath, manager }) => {
      await createScaffold(manager)

      const written = JSON.parse(await Deno.readTextFile(join(projectPath, 'gen-new', 'deno.json')))
      assertEquals(written.imports, undefined)
      await manager.cleanup()
    }
  )
})

Deno.test('Generator.clone - --force still refuses a core conflict, and writes nothing', async () => {
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0', '@skmtc/gen-typescript': './gen-typescript/mod.ts' },
      files: {
        'gen-typescript/deno.json': JSON.stringify({ imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0' } })
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      // --force replaces clones; it does not skip the check (owner, 2026-11-24).
      await assertRejects(() => generator.clone({ denoJson, manager, force: true }), CoreConflictError)

      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.28.0')
      assertEquals(await exists(join(projectPath, 'gen-fixture')), false)
      await manager.cleanup()
    }
  )
})

/** A generator folder's deno.json on `version`; a clone also carries the package `name`. */
const onCore = (version: string, name?: string) =>
  JSON.stringify({ ...(name === undefined ? {} : { name }), imports: { '@skmtc/core': `jsr:@skmtc/core@${version}` } })

const toPeer = () =>
  Generator.create({
    projectName: 'clone-test',
    scopeName: '@skmtc',
    packageName: 'gen-peer',
    version: '0.3.0'
  })

Deno.test('cloneGenerators - --force replaces two clones and moves them to a new core in one command', async () => {
  // Both clones are on core 0.28.0; the published versions need 0.29.0.
  await withCloneProject(
    {
      imports: {
        '@skmtc/core': 'jsr:@skmtc/core@0.28.0',
        '@skmtc/gen-fixture': './gen-fixture/mod.ts',
        '@skmtc/gen-peer': './gen-peer/mod.ts'
      },
      workspace: ['./gen-fixture', './gen-peer'],
      files: {
        'gen-fixture/deno.json': onCore('0.28.0', '@skmtc/gen-fixture'),
        'gen-fixture/src/Dropped.ts': 'export const dropped = true\n',
        'gen-peer/deno.json': onCore('0.28.0', '@skmtc/gen-peer')
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const results = await cloneGenerators({
        generators: [generator, toPeer()],
        denoJson,
        manager,
        force: true
      })

      assertEquals(results, [
        { moduleName: '@skmtc/gen-fixture', version: '0.2.8' },
        { moduleName: '@skmtc/gen-peer', version: '0.3.0' }
      ])
      // The old clones' core 0.28.0 does not count: the pin moves to 0.29.0.
      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.29.0')
      assertEquals(await exists(join(projectPath, 'gen-fixture', 'src', 'QueryFn.ts')), true)
      assertEquals(await exists(join(projectPath, 'gen-peer', 'mod.ts')), true)
      // A replace deletes the folder first, so a file the new version dropped is gone.
      assertEquals(await exists(join(projectPath, 'gen-fixture', 'src', 'Dropped.ts')), false)
      // Each folder is listed once, as before the replace.
      assertEquals(denoJson.contents.workspace, ['./gen-fixture', './gen-peer'])
      await manager.cleanup()
    }
  )
})

Deno.test('cloneGenerators - without --force, an existing clone refuses and nothing is written', async () => {
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0', '@skmtc/gen-fixture': './gen-fixture/mod.ts' },
      files: {
        'gen-fixture/deno.json': onCore('0.28.0', '@skmtc/gen-fixture'),
        'gen-fixture/src/Edited.ts': 'export const mine = 1\n'
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const error = await assertRejects(
        () => cloneGenerators({ generators: [generator, toPeer()], denoJson, manager }),
        AlreadyClonedError
      )

      assertEquals(error.generatorIds, ['@skmtc/gen-fixture'])
      assertStringIncludes(error.message, 'Already cloned: @skmtc/gen-fixture (./gen-fixture).')
      assertStringIncludes(error.message, 'Pass --force to replace it')
      // A clone is a one-time copy for local edits: they stay.
      assertEquals(await exists(join(projectPath, 'gen-fixture', 'src', 'Edited.ts')), true)
      assertEquals(await exists(join(projectPath, 'gen-peer')), false)
      assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.28.0')
      await manager.cleanup()
    }
  )
})

Deno.test(
  'cloneGenerators - a generator that stays on another core stops the command before any file is written',
  async () => {
    await withCloneProject(
      {
        imports: {
          '@skmtc/core': 'jsr:@skmtc/core@0.28.0',
          '@skmtc/gen-typescript': './gen-typescript/mod.ts'
        },
        files: { 'gen-typescript/deno.json': onCore('0.28.0') }
      },
      async ({ projectPath, denoJson, manager, generator }) => {
        const error = await assertRejects(
          () =>
            cloneGenerators({
              generators: [generator, toPeer()],
              denoJson,
              manager
            }),
          CoreConflictError
        )

        // The generator that stays is in the list, with its folder.
        assertEquals(error.requirements, [
          {
            generatorId: '@skmtc/gen-typescript',
            range: '0.28.0',
            localPath: './gen-typescript'
          },
          { generatorId: '@skmtc/gen-fixture', range: '0.29.0' },
          { generatorId: '@skmtc/gen-peer', range: '0.29.0' }
        ])
        assertEquals(denoJson.contents.imports?.['@skmtc/core'], 'jsr:@skmtc/core@0.28.0')
        // Neither clone was written, including the first one in the command.
        assertEquals(await exists(join(projectPath, 'gen-fixture', 'mod.ts')), false)
        assertEquals(await exists(join(projectPath, 'gen-peer', 'mod.ts')), false)
        await manager.cleanup()
      }
    )
  }
)

Deno.test('cloneGenerators - a peer named later in the command resolves to its local copy too', async () => {
  // gen-fixture's published deno.json pins jsr:@skmtc/gen-zod. Cloned first,
  // it used to keep that pin while the root pointed gen-zod at ./gen-zod, so
  // the bundle loaded two copies of gen-zod.
  await withCloneProject(
    { imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0' } },
    async ({ projectPath, denoJson, manager, generator }) => {
      const zod = Generator.create({
        projectName: 'clone-test',
        scopeName: '@skmtc',
        packageName: 'gen-zod',
        version: '0.2.7'
      })

      await cloneGenerators({ generators: [generator, zod], denoJson, manager })
      await manager.cleanup()

      const fixtureDenoJson = JSON.parse(
        await Deno.readTextFile(join(projectPath, 'gen-fixture', 'deno.json'))
      )
      assertEquals('@skmtc/gen-zod' in fixtureDenoJson.imports, false)
      assertEquals(denoJson.contents.imports?.['@skmtc/gen-zod'], './gen-zod/mod.ts')
    }
  )
})

Deno.test('cloneGenerators - a path and a pin with a subpath stay in the clone, and a package goes to the root', async () => {
  // './src/' is relative to the deno.json that has it: in the root it would
  // name a folder of the project, and two clones would share one entry.
  await withCloneProject(
    { imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0' } },
    async ({ projectPath, denoJson, manager }) => {
      await cloneGenerators({ generators: [toPeer()], denoJson, manager })
      await manager.cleanup()

      const peerDenoJson = JSON.parse(await Deno.readTextFile(join(projectPath, 'gen-peer', 'deno.json')))
      // `unused` stays too: no specifier names it, and a pin can be in use
      // with none, as the package of `compilerOptions.jsxImportSource` is.
      assertEquals(peerDenoJson.imports, {
        '@/': './src/',
        '@std/fmt/colors': 'jsr:@std/fmt@^1.0.0/colors',
        unused: 'npm:unused@1.0.0'
      })
      // The core is exact in the published deno.json. The record has its minor.
      assertEquals(peerDenoJson.skmtc.imports, {
        '@skmtc/core': 'jsr:@skmtc/core@^0.29.0',
        '@std/fmt': 'jsr:@std/fmt@^1.0.0',
        'tiny-invariant': 'npm:tiny-invariant@^1.3.3',
        valibot: 'npm:valibot@1.5.0'
      })
      // `@std/fmt` is the pin that the rewrite to bare specifiers adds for
      // the package. `unused` is not here: no source file names it.
      assertEquals(denoJson.contents.imports, {
        '@skmtc/core': 'jsr:@skmtc/core@0.29.0',
        '@std/fmt': 'jsr:@std/fmt@^1.0.0',
        'tiny-invariant': 'npm:tiny-invariant@^1.3.3',
        valibot: 'npm:valibot@1.5.0',
        '@skmtc/gen-peer': './gen-peer/mod.ts'
      })
    }
  )
})

Deno.test('cloneGenerators - a failed write keeps the clones before it, recorded in the root', async () => {
  // A file where gen-peer's folder would go makes its write fail.
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.28.0' },
      files: { 'gen-peer': 'not a folder' }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      await assertRejects(() => cloneGenerators({ generators: [generator, toPeer()], denoJson, manager }))
      // The manager's cleanup is what `Project.cloneGenerators` runs in `finally`.
      await manager.cleanup()

      const root = JSON.parse(await Deno.readTextFile(join(projectPath, 'deno.json')))
      assertEquals(root.imports['@skmtc/core'], 'jsr:@skmtc/core@0.29.0')
      assertEquals(root.imports['@skmtc/gen-fixture'], './gen-fixture/mod.ts')
      assertEquals('@skmtc/gen-peer' in root.imports, false)
      assertEquals(await exists(join(projectPath, 'gen-fixture', 'src', 'QueryFn.ts')), true)
    }
  )
})

Deno.test('cloneGenerators - a folder that holds another generator is never replaced, even with --force', async () => {
  // The folder is ./<package> with no scope, so @acme/gen-fixture (made with
  // `skmtc create`) sits where @skmtc/gen-fixture would go.
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0', '@acme/gen-fixture': './gen-fixture/mod.ts' },
      files: {
        'gen-fixture/deno.json': onCore('0.29.0', '@acme/gen-fixture'),
        'gen-fixture/mod.ts': 'export const acme = true\n'
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const error = await assertRejects(
        () => cloneGenerators({ generators: [generator], denoJson, manager, force: true }),
        FolderInUseError
      )

      assertStringIncludes(error.message, './gen-fixture holds @acme/gen-fixture, not @skmtc/gen-fixture.')
      assertEquals(
        await Deno.readTextFile(join(projectPath, 'gen-fixture', 'mod.ts')),
        'export const acme = true\n'
      )
      await manager.cleanup()
    }
  )
})

Deno.test('cloneGenerators - a folder whose deno.json names no package is never replaced', async () => {
  await withCloneProject(
    {
      imports: { '@skmtc/core': 'jsr:@skmtc/core@0.29.0' },
      files: { 'gen-fixture/notes.txt': 'mine\n' }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      const error = await assertRejects(
        () => cloneGenerators({ generators: [generator], denoJson, manager, force: true }),
        FolderInUseError
      )

      assertStringIncludes(error.message, 'is not a clone of @skmtc/gen-fixture')
      assertEquals(await exists(join(projectPath, 'gen-fixture', 'notes.txt')), true)
      await manager.cleanup()
    }
  )
})

Deno.test('cloneGenerators - --force over a conflict that stays deletes no clone', async () => {
  // Review of #377: the suggested replace command, when another generator
  // stays on the old core. The check refuses before any folder is deleted.
  await withCloneProject(
    {
      imports: {
        '@skmtc/core': 'jsr:@skmtc/core@0.28.0',
        '@skmtc/gen-peer': './gen-peer/mod.ts',
        '@skmtc/gen-typescript': './gen-typescript/mod.ts'
      },
      files: {
        'gen-peer/deno.json': onCore('0.28.0', '@skmtc/gen-peer'),
        'gen-peer/src/Edited.ts': 'export const mine = 1\n',
        'gen-typescript/deno.json': onCore('0.28.0')
      }
    },
    async ({ projectPath, denoJson, manager, generator }) => {
      await assertRejects(
        () => cloneGenerators({ generators: [generator, toPeer()], denoJson, manager, force: true }),
        CoreConflictError
      )

      assertEquals(await exists(join(projectPath, 'gen-peer', 'src', 'Edited.ts')), true)
      assertEquals(await exists(join(projectPath, 'gen-fixture')), false)
      await manager.cleanup()
    }
  )
})
