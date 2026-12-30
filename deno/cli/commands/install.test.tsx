import type React from 'react'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { printInstallResult, renderInstall } from './install.tsx'
import { spy, assertSpyCalls, assertSpyCall } from '@std/testing/mock'
import type { InkRenderFn } from '@/commands/types.ts'
import type { Instance } from 'ink'
import type { AppProps } from '@/components/App.tsx'
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { AddedForStack } from '@/lib/complete-stack.ts'
import type { InstallHeadlessResult } from '@/lib/install-headless.ts'
import { withCapturedExit, withFakeTty } from '@/tests/strict-mode-helpers.test.ts'

Deno.test('renderInstall - interactive mode mounts the Ink App with the expected state', async () => {
  await withFakeTty(async () => {
    const manager = createMockManager()

    const skmtcRoot = createMockSkmtcRoot(manager)
    const testProjectName = 'test-project'
    const renderSpy = spy((_element: React.ReactNode) => ({}) as Instance)
    const AppSpy = (_props: AppProps): React.JSX.Element => 'AppSpy' as unknown as React.JSX.Element

    await renderInstall({
      skmtcRoot,
      projectName: testProjectName,
      generators: undefined,
      renderFn: renderSpy as InkRenderFn,
      AppComponent: AppSpy
    })

    assertSpyCalls(renderSpy, 1)
    assertSpyCall(renderSpy, 0, {
      args: [
        // deno-lint-ignore jsx-key
        <AppSpy
          initialState={{
            view: {
              page: 'install-generator',
              projectName: testProjectName,
              generators: undefined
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

const addedTypescript: AddedForStack = {
  moduleName: '@skmtc/gen-typescript',
  version: '0.2.37',
  neededBy: [{ moduleName: '@skmtc/gen-zod', resolved: ['0.2.37'] }],
  skipped: true
}

Deno.test('printInstallResult - text format reports installed ids + verify hint', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInstallResult(
      {
        projectName: 'my-api',
        installed: ['@skmtc/gen-zod', '@skmtc/gen-tanstack-query'],
        added: [],
        stillSkipped: [],
        // Remote-only projects rebundle like any other: generate
        // loads the project-local bundle.js.
        bundle: {
          type: 'bundled',
          projectName: 'my-api',
          bundlePath: '.skmtc/my-api/bundle.js'
        },
        // The install made the schema of the config for the first time.
        configSchema: { type: 'created', path: '.skmtc/my-api/.settings/config.schema.json' }
      },
      { format: 'text' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs, [
    'Installed 2 generator(s) in "my-api":',
    '  - @skmtc/gen-zod',
    '  - @skmtc/gen-tanstack-query',
    '\nRebundled: .skmtc/my-api/bundle.js',
    'Config schema written: .skmtc/my-api/.settings/config.schema.json',
    'Verify with: cat .skmtc/my-api/deno.json'
  ])
})

Deno.test('printInstallResult - text format reports rebundle when project has a local generator', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInstallResult(
      {
        projectName: 'my-api',
        installed: ['@skmtc/gen-zod'],
        added: [addedTypescript],
        stillSkipped: ['@skmtc/gen-zod'],
        // Hybrid project (had a clone, now adding a remote): the post-
        // install rebundle picks up the new cross-generator import.
        bundle: {
          type: 'bundled',
          projectName: 'my-api',
          bundlePath: '.skmtc/my-api/bundle.js'
        },
        configSchema: undefined
      },
      { format: 'text' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs, [
    'Installed 1 generator(s) in "my-api":',
    '  - @skmtc/gen-zod',
    'Added 1 generator(s) that other generators need, and put each in settings.skip:',
    '  - @skmtc/gen-typescript@0.2.37 (needed by @skmtc/gen-zod)',
    'Still skipped: @skmtc/gen-zod. To generate for every subject, remove it from settings.skip of "my-api".',
    '\nRebundled: .skmtc/my-api/bundle.js',
    'Verify with: cat .skmtc/my-api/deno.json'
  ])
})

Deno.test('printInstallResult - json format emits a parseable object with verifyWith hint', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printInstallResult(
      {
        projectName: 'my-api',
        installed: ['@skmtc/gen-zod'],
        added: [addedTypescript],
        stillSkipped: ['@skmtc/gen-zod'],
        bundle: {
          type: 'bundled',
          projectName: 'my-api',
          bundlePath: '.skmtc/my-api/bundle.js'
        },
        configSchema: undefined
      },
      { format: 'json' }
    )
  } finally {
    console.log = original
  }
  assertEquals(logs.length, 1)
  const parsed: InstallHeadlessResult & { verifyWith: string } = JSON.parse(logs[0])
  assertEquals(parsed.projectName, 'my-api')
  assertEquals(parsed.installed, ['@skmtc/gen-zod'])
  assertEquals(parsed.added, [addedTypescript])
  assertEquals(parsed.stillSkipped, ['@skmtc/gen-zod'])
  assertEquals(parsed.bundle.type, 'bundled')
  assertEquals(parsed.verifyWith, 'cat .skmtc/my-api/deno.json')
})

Deno.test('renderInstall - missing project name fails with a recipe error in strict mode', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInstall({
      projectName: undefined,
      generators: ['@skmtc/gen-zod'],
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'missing required argument: <project>')
  assertStringIncludes(errors[0], 'skmtc install <generators...> <project>')
  assertStringIncludes(errors[0], 'ls .skmtc/')
})

Deno.test('renderInstall - missing generators fails with a recipe error in strict mode', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInstall({
      projectName: 'my-api',
      generators: undefined,
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'missing required argument: <generators...>')
})

Deno.test('renderInstall - empty generators array also fails (not just undefined)', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInstall({
      projectName: 'my-api',
      generators: [],
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'missing required argument: <generators...>')
})

Deno.test('renderInstall - more than one non-specifier names the expected usage', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInstall({
      projectName: undefined,
      generators: undefined,
      unrecognized: ['gen-zod', 'my-api'],
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'expected one project, got "gen-zod", "my-api"')
  assertStringIncludes(errors[0], 'Usage:   skmtc install <generators...> <project>')
})

Deno.test('renderInstall - an unknown project fails with a recipe error in strict mode', async () => {
  const skmtcRoot = createMockSkmtcRoot(createMockManager())

  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderInstall({
      skmtcRoot,
      projectName: 'missing-project',
      generators: ['@skmtc/gen-zod'],
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'project "missing-project" not found')
  assertStringIncludes(errors[0], 'ls .skmtc/')
})
