import type React from 'react'
import { assertEquals } from '@std/assert/equals'
import { assertStringIncludes } from '@std/assert/string-includes'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { createMockProject } from '@/tests/mocks/project.mock.ts'
import { printInitResult, renderInit } from './init.tsx'
import { spy, assertSpyCalls, assertSpyCall } from '@std/testing/mock'
import type { InkRenderFn } from '@/commands/types.ts'
import type { Instance } from 'ink'
import type { AppProps } from '@/components/App.tsx'
import type { Generator } from '@/types/generator.ts'
import {
  captureStdout,
  withCapturedExit,
  withFakeTty
} from '@/tests/strict-mode-helpers.test.ts'
import { validateBasePath, InvalidBasePathError } from '@/lib/init-headless.ts'
import { assertThrows } from '@std/assert/throws'
import { existsSync } from '@std/fs/exists'
import { join } from '@std/path/join'
import { type RootLocation, toRootLocation } from '@/lib/to-root-path.ts'
import { withRootFolders } from '@/tests/mocks/root-folders.mock.ts'

const rootLocation: RootLocation = { rootPath: '/work/app', rootFrom: 'currentFolder' }
const projectPath = join('/work/app', '.skmtc', 'my-api')

const mockGenerators: Generator[] = [
  {
    scope: 'skmtc',
    packageName: 'gen-typescript',
    dependencies: []
  },
  {
    scope: 'skmtc',
    packageName: 'gen-zod',
    dependencies: []
  }
]

Deno.test('renderInit - interactive mode mounts the Ink App with the expected state', async () => {
  await withFakeTty(async () => {
    const manager = createMockManager()

    const skmtcRoot = createMockSkmtcRoot(manager)
    const testProjectName = 'test-project'
    const testBasePath = './src'
    const renderSpy = spy((_element: React.ReactNode) => ({}) as Instance)
    const AppSpy = (_props: AppProps): React.JSX.Element => 'AppSpy' as unknown as React.JSX.Element

    await renderInit({
      skmtcRoot,
      projectName: testProjectName,
      basePath: testBasePath,
      renderFn: renderSpy as InkRenderFn,
      AppComponent: AppSpy,
      findAliasRootFn: () => ({
        type: 'found',
        aliasRoot: { path: 'app/src', from: 'tsconfig.json' }
      })
    })

    assertSpyCalls(renderSpy, 1)
    assertSpyCall(renderSpy, 0, {
      args: [
        // deno-lint-ignore jsx-key
        <AppSpy
          initialState={{
            view: {
              page: 'create-project',
              projectName: testProjectName,
              basePath: testBasePath,
              // The view carries the alias: it is the default of the
              // basePath prompt, and the source of the mismatch warning.
              aliasRoot: { path: 'app/src', from: 'tsconfig.json' }
            },
            skmtcRoot,
            message: null,
            interactive: false,
            shortcuts: [],
            generators: []
          }}
        />
      ]
    })
  })
})

Deno.test('renderInit - interactive mode with the name of an existing folder renders nothing', async () => {
  await withFakeTty(async () => {
    const skmtcRoot = createMockSkmtcRoot(createMockManager())
    const renderSpy = spy((_element: React.ReactNode) => ({}) as Instance)

    const { exitCode } = await withCapturedExit(async () => {
      await renderInit({
        skmtcRoot,
        projectName: 'project-1',
        basePath: './src',
        renderFn: renderSpy as InkRenderFn
      })
    })

    assertEquals(exitCode, 0)
    // The Ink flow would create the project over the folder's files.
    assertSpyCalls(renderSpy, 0)
  })
})

Deno.test('printInitResult - text format for created project', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'created', projectName: 'my-api', basePath: './src', ...rootLocation },
      { format: 'text' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs[0], `Initialized project "my-api" at ${projectPath}`)
  assertStringIncludes(logs[1], 'basePath: ./src')
  assertStringIncludes(logs[2], 'skmtc install <generators...> my-api')
})

Deno.test('printInitResult - text format for existing project (no-op)', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'existed', projectName: 'my-api', ...rootLocation },
      { format: 'text' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs.length, 1)
  assertStringIncludes(logs[0], `already exists at ${projectPath}`)
  assertStringIncludes(logs[0], 'nothing to do')
})

Deno.test('printInitResult - json format includes nextStep hint for created projects', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'created', projectName: 'my-api', basePath: './src', ...rootLocation },
      { format: 'json' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs.length, 1)
  const parsed = JSON.parse(logs[0])
  assertEquals(parsed.type, 'created')
  assertEquals(parsed.basePath, './src')
  assertEquals(parsed.nextStep, 'skmtc install <generators...> my-api')
})

Deno.test('printInitResult - json format nextStep is null when project already existed', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'existed', projectName: 'my-api', ...rootLocation },
      { format: 'json' }
    )
  } finally {
    console.log = original
  }
  const parsed = JSON.parse(logs[0])
  assertEquals(parsed.type, 'existed')
  assertEquals(parsed.nextStep, null)
})

Deno.test('renderInit - missing projectName fails with recipe', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      projectName: undefined,
      basePath: './src',
      noInputFlag: true
    })
  })
  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'missing required argument: <projectName>')
})

Deno.test('renderInit - missing basePath fails with recipe', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      projectName: 'my-api',
      basePath: undefined,
      noInputFlag: true,
      // The test runs in the CLI package, whose deno.json maps `@/`.
      findAliasRootFn: () => ({ type: 'none' })
    })
  })
  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'missing required argument: <basePath>')
  // The discover hint surfaces the `@`-alias convention from
  // friction #24 so callers don't have to read the skill to know it.
  assertStringIncludes(errors[0], '@')
  assertStringIncludes(errors[0], 'skmtc found no `@/` alias in tsconfig.json')
})

// Generated files import each other through `@/`, so the folder that alias
// points to is the one right answer for basePath when the caller gives none.
Deno.test('renderInit - with no basePath, the folder of the "@/" alias is the basePath', async () => {
  const skmtcRoot = createMockSkmtcRoot(createMockManager(), { projects: [] })
  const exits: (number | undefined)[] = []

  const logs = await captureStdout(async () => {
    const { exitCode } = await withCapturedExit(async () => {
      await renderInit({
        skmtcRoot,
        projectName: 'my-api',
        basePath: undefined,
        jsonFlag: true,
        findAliasRootFn: () => ({
        type: 'found',
        aliasRoot: { path: 'app/src', from: 'tsconfig.json' }
      })
      })
    })
    exits.push(exitCode)
  })

  assertEquals(exits, [0])
  assertEquals(skmtcRoot.toProjectNames(), ['my-api'])
  assertEquals(JSON.parse(logs[0]), {
    type: 'created',
    projectName: 'my-api',
    basePath: 'app/src',
    ...toRootLocation(),
    basePathFrom: 'alias',
    alias: { path: 'app/src', from: 'tsconfig.json', matches: true },
    nextStep: 'skmtc install <generators...> my-api'
  })
})

// The trap: a basePath that is not the alias folder generates files whose
// imports of each other do not resolve, and nothing else reports it.
Deno.test('printInitResult - a basePath that is not the alias folder gets a warning', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'created', projectName: 'my-api', basePath: 'src/generated', ...rootLocation },
      {
        format: 'text',
        basePathFrom: 'argument',
        alias: { path: 'src', from: 'tsconfig.json', matches: false }
      }
    )
  } finally {
    console.log = original
  }

  assertStringIncludes(logs[1], 'basePath: src/generated')
  assertStringIncludes(
    logs[2],
    'Warning: "@/" points to "src" (tsconfig.json), not to "src/generated".'
  )
  assertStringIncludes(logs[3], 'skmtc install <generators...> my-api')
})

Deno.test('printInitResult - a basePath that is the alias folder gets no warning', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInitResult(
      { type: 'created', projectName: 'my-api', basePath: './src', ...rootLocation },
      {
        format: 'text',
        basePathFrom: 'argument',
        alias: { path: 'src', from: 'tsconfig.json', matches: true }
      }
    )
  } finally {
    console.log = original
  }

  assertEquals(logs.length, 3)
})

/** What `skmtc init my-api ./src` prints in the current folder, with no mocks. */
const runInit = async (jsonFlag: boolean): Promise<string[]> =>
  await captureStdout(async () => {
    const { exitCode } = await withCapturedExit(async () => {
      await renderInit({ projectName: 'my-api', basePath: './src', jsonFlag, noInputFlag: true })
    })
    assertEquals(exitCode, 0)
  })

const toWarningLine = (rootPath: string): string =>
  `  Warning: the Skmtc root is "${rootPath}", a folder above the current folder, and ` +
  'basePath is relative to that root. For a root in the current folder, run ' +
  '`mkdir .skmtc`, then `skmtc init` again.'

// The trap: `init` in a folder below another Skmtc root writes the project
// into that root, and its result did not say so (#777).
Deno.test('renderInit - below a folder with .skmtc/, the JSON result names that root', async () => {
  await withRootFolders('ancestor', async rootPath => {
    const created = await runInit(true)

    assertEquals(created.length, 1)
    assertEquals(JSON.parse(created[0]), {
      type: 'created',
      projectName: 'my-api',
      basePath: './src',
      rootPath,
      rootFrom: 'ancestor',
      basePathFrom: 'argument',
      nextStep: 'skmtc install <generators...> my-api'
    })
    assertEquals(existsSync(join(rootPath, '.skmtc', 'my-api', 'deno.json')), true)

    const existed = await runInit(true)

    assertEquals(JSON.parse(existed[0]), {
      type: 'existed',
      projectName: 'my-api',
      rootPath,
      rootFrom: 'ancestor',
      nextStep: null
    })
  })
})

Deno.test('renderInit - below a folder with .skmtc/, the text result has one warning', async () => {
  await withRootFolders('ancestor', async rootPath => {
    const logs = await runInit(false)

    assertEquals(
      logs[0],
      `Initialized project "my-api" at ${join(rootPath, '.skmtc', 'my-api')}`
    )
    assertEquals(logs.filter(line => line.includes('Warning:')), [toWarningLine(rootPath)])
  })
})

// A later `install` would change the project of another app.
Deno.test('renderInit - a project that exists in a root above gets the warning too', async () => {
  await withRootFolders('ancestor', async rootPath => {
    await runInit(false)

    const expected = [
      `Project "my-api" already exists at ${join(rootPath, '.skmtc', 'my-api')} — nothing to do.`,
      toWarningLine(rootPath)
    ]

    assertEquals(await runInit(false), expected)

    const atTerminal = await captureStdout(async () => {
      await withFakeTty(async () => {
        await withCapturedExit(async () => {
          await renderInit({ projectName: 'my-api', basePath: './src' })
        })
      })
    })

    assertEquals(atTerminal, expected)
  })
})

Deno.test('renderInit - with no .skmtc/ above, the root is the current folder', async () => {
  await withRootFolders('currentFolder', async rootPath => {
    const result = JSON.parse((await runInit(true))[0])

    assertEquals(result.rootPath, rootPath)
    assertEquals(result.rootFrom, 'currentFolder')
  })
})

Deno.test('renderInit - with no .skmtc/ above, the text result has no warning', async () => {
  await withRootFolders('currentFolder', async rootPath => {
    const logs = await runInit(false)

    assertEquals(logs, [
      `Initialized project "my-api" at ${join(rootPath, '.skmtc', 'my-api')}`,
      '  basePath: ./src',
      '\nNext: skmtc install <generators...> my-api'
    ])
  })
})

Deno.test('validateBasePath - rejects absolute paths (friction #13)', () => {
  // Pre-fix, an absolute basePath was silently concatenated onto
  // the SKMTC root, producing artifacts at
  // <skmtc-root>/<absolute-path>/... Now it throws so the caller
  // can correct the invocation.
  assertThrows(
    () => validateBasePath('/Users/dmitri/web/src'),
    InvalidBasePathError,
    'absolute path'
  )
})

// The trap: core's settings schema rejects a `..` segment, so a config
// that `init` wrote with one was read as no config by every later command.
Deno.test('validateBasePath - rejects a ".." segment, as the settings schema does', () => {
  for (const basePath of ['../shared/src', './src/../../out', '..\\out']) {
    assertThrows(() => validateBasePath(basePath), InvalidBasePathError, 'no ".." segments')
  }
  assertEquals(validateBasePath('a/..b/c'), 'a/..b/c')
})

// The trap: the alias folder was the basePath with no argument, and an
// alias outside the app root gave `../shared/src`, which init then wrote.
Deno.test('renderInit - an alias outside the app root is not the basePath, and the error names it', async () => {
  const skmtcRoot = createMockSkmtcRoot(createMockManager(), { projects: [] })
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      skmtcRoot,
      projectName: 'my-api',
      basePath: undefined,
      noInputFlag: true,
      findAliasRootFn: () => ({ type: 'outside', target: '../shared/src', from: 'tsconfig.json' })
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(skmtcRoot.toProjectNames(), [])
  assertStringIncludes(errors[0], 'missing required argument: <basePath>')
  assertStringIncludes(errors[0], '"@/" points to "../shared/src" (tsconfig.json), a folder outside')
})

Deno.test('renderInit - an extended config that cannot be read is named, not reported as no alias', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      projectName: 'my-api',
      basePath: undefined,
      noInputFlag: true,
      findAliasRootFn: () => ({ type: 'unreadable', extended: '@acme/tsconfig', from: 'tsconfig.json' })
    })
  })

  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'tsconfig.json extends "@acme/tsconfig", and skmtc could not read that config')
  assertEquals(errors[0].includes('found no'), false)
})

Deno.test('renderInit - a basePath with a ".." segment in strict mode fails with recipe', async () => {
  const skmtcRoot = createMockSkmtcRoot(createMockManager(), { projects: [] })
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      skmtcRoot,
      projectName: 'my-api',
      basePath: '../shared/src',
      noInputFlag: true,
      findAliasRootFn: () => ({ type: 'none' })
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(skmtcRoot.toProjectNames(), [])
  assertStringIncludes(errors[0], 'no ".." segments')
})

Deno.test('validateBasePath - accepts relative paths', () => {
  assertEquals(validateBasePath('./src'), './src')
  assertEquals(validateBasePath('src'), 'src')
  assertEquals(validateBasePath('mobile-app/src'), 'mobile-app/src')
})

Deno.test('renderInit - absolute basePath in strict mode fails with recipe', async () => {
  const skmtcRoot = createMockSkmtcRoot(createMockManager(), { projects: [] })
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInit({
      skmtcRoot,
      projectName: 'my-api',
      basePath: '/Users/dmitri/src',
      noInputFlag: true
    })
  })
  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'missing required argument: <basePath>')
  assertStringIncludes(errors[0], 'absolute path')
})

Deno.test('init - creates new project with multiple generators', async () => {
  const manager = createMockManager()

  const skmtcRoot = createMockSkmtcRoot(manager, { projects: [] })

  const createdProject: {
    name: string | null
    basePath: string | null
    generators: string[] | null
  } = { name: null, basePath: null, generators: null }

  skmtcRoot.createProject = ({ name, basePath, generators }) => {
    createdProject.name = name
    createdProject.basePath = basePath
    createdProject.generators = generators
    const mockProject = createMockProject(manager, { name, generators })
    skmtcRoot.projects.push(mockProject)
    return Promise.resolve(mockProject)
  }

  // Simulate the project creation flow
  const projectName = 'my-new-project'
  const generators = ['@skmtc/gen-typescript', '@skmtc/gen-zod']
  const basePath = 'src'

  await skmtcRoot.createProject({
    name: projectName,
    basePath,
    generators,
    availableGenerators: mockGenerators
  })

  assertEquals(createdProject.name, 'my-new-project')
  assertEquals(createdProject.basePath, 'src')
  assertEquals(createdProject.generators, ['@skmtc/gen-typescript', '@skmtc/gen-zod'])
})

Deno.test('init - handles project creation with single generator', async () => {
  const manager = createMockManager()

  const skmtcRoot = createMockSkmtcRoot(manager, { projects: [] })

  const createdProject: {
    name: string | null
    basePath: string | null
    generators: string[] | null
  } = { name: null, basePath: null, generators: null }

  skmtcRoot.createProject = ({ name, basePath, generators }) => {
    createdProject.name = name
    createdProject.basePath = basePath
    createdProject.generators = generators
    const mockProject = createMockProject(manager, { name, generators })
    skmtcRoot.projects.push(mockProject)
    return Promise.resolve(mockProject)
  }

  // Simulate the project creation flow
  const projectName = 'simple-project'
  const generators = ['@skmtc/gen-typescript']
  const basePath = './lib'

  await skmtcRoot.createProject({
    name: projectName,
    basePath,
    generators,
    availableGenerators: mockGenerators
  })

  assertEquals(createdProject.name, 'simple-project')
  assertEquals(createdProject.basePath, './lib')
  assertEquals(createdProject.generators, ['@skmtc/gen-typescript'])
})
