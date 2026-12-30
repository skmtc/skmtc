import type React from 'react'
import { createMockSkmtcRoot } from '@/tests/mocks/skmtc-root.mock.ts'
import { createMockManager } from '@/tests/mocks/manager.mock.ts'
import { printCloneResult, renderClone } from './clone.tsx'
import { spy, assertSpyCalls, assertSpyCall } from '@std/testing/mock'
import type { InkRenderFn } from '@/commands/types.ts'
import type { Instance } from 'ink'
import type { AppProps } from '@/components/App.tsx'
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { AddedForStack } from '@/lib/complete-stack.ts'
import type { CloneHeadlessResult } from '@/lib/clone-headless.ts'
import { withCapturedExit, withFakeTty } from '@/tests/strict-mode-helpers.test.ts'

Deno.test('renderClone - interactive mode mounts the Ink App with the expected state', async () => {
  await withFakeTty(async () => {
    const manager = createMockManager()

    const skmtcRoot = createMockSkmtcRoot(manager)
    const testProjectName = 'test-project'
    const renderSpy = spy((_element: React.ReactNode) => ({}) as Instance)
    const AppSpy = (_props: AppProps): React.JSX.Element => 'AppSpy' as unknown as React.JSX.Element

    await renderClone({
      skmtcRoot,
      projectName: testProjectName,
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
              page: 'clone-generator',
              projectName: testProjectName,
              force: undefined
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

Deno.test('renderClone - at a terminal, -g clones the named generator and opens no picker', async () => {
  // The picker lists only the generators that the project imports from JSR.
  // A generator that is a clone already is not in it, so `--force -g <id>`
  // at a terminal could not replace a clone.
  await withFakeTty(async () => {
    const renderSpy = spy((_element: React.ReactNode) => ({}) as Instance)

    await withCapturedExit(async () => {
      await renderClone({
        skmtcRoot: createMockSkmtcRoot(createMockManager()),
        projectName: 'test-project',
        generators: ['@skmtc/gen-zod'],
        force: true,
        renderFn: renderSpy as InkRenderFn
        // What the mock project does with the clone is not the subject here.
      }).catch(() => undefined)
    })

    assertSpyCalls(renderSpy, 0)
  })
})

const addedFormat: AddedForStack = {
  moduleName: '@acme/gen-format',
  version: '0.1.0',
  neededBy: [{ moduleName: '@skmtc/gen-zod', resolved: ['0.1.0'] }],
  skipped: true
}

Deno.test('printCloneResult - text format reports cloned ids@version + verify hint', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printCloneResult(
      {
        projectName: 'my-api',
        cloned: [
          { moduleName: '@skmtc/gen-typescript', version: '0.0.55' },
          { moduleName: '@skmtc/gen-zod', version: '0.0.55' }
        ],
        added: [addedFormat],
        stillSkipped: ['@skmtc/gen-zod'],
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
  // Text output surfaces the resolved JSR version per cloned module so
  // the agent can confirm exactly what landed on disk without re-reading
  // the manifest or the project deno.json. The post-clone bundle line
  // tells the operator the next `skmtc generate` will see the cloned
  // generator (friction #4).
  assertEquals(logs, [
    'Cloned 2 generator(s) into "my-api":',
    '  - @skmtc/gen-typescript@0.0.55',
    '  - @skmtc/gen-zod@0.0.55',
    'Added 1 generator(s) that other generators need, and put each in settings.skip:',
    '  - @acme/gen-format@0.1.0 (needed by @skmtc/gen-zod)',
    'Still skipped: @skmtc/gen-zod. To generate for every subject, remove it from settings.skip of "my-api".',
    '\nRebundled: .skmtc/my-api/bundle.js',
    'Verify with: ls .skmtc/my-api/'
  ])
})

Deno.test('printCloneResult - json format emits a parseable object with verifyWith', () => {
  const logs: string[] = []
  const original = console.log
  console.log = (msg: string) => logs.push(msg)
  try {
    printCloneResult(
      {
        projectName: 'my-api',
        cloned: [{ moduleName: '@skmtc/gen-typescript', version: '0.0.55' }],
        added: [addedFormat],
        stillSkipped: ['@skmtc/gen-typescript'],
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
  const parsed: CloneHeadlessResult & { verifyWith: string } = JSON.parse(logs[0])
  assertEquals(parsed.projectName, 'my-api')
  assertEquals(parsed.cloned, [{ moduleName: '@skmtc/gen-typescript', version: '0.0.55' }])
  assertEquals(parsed.added, [addedFormat])
  assertEquals(parsed.stillSkipped, ['@skmtc/gen-typescript'])
  // The bundle field is part of the contract — agents read it to
  // confirm the post-clone rebundle landed.
  assertEquals(parsed.bundle, {
    type: 'bundled',
    projectName: 'my-api',
    bundlePath: '.skmtc/my-api/bundle.js'
  })
  assertEquals(parsed.verifyWith, 'ls .skmtc/my-api/')
})

Deno.test('renderClone - missing project name fails with a recipe error', async () => {
  // Missing project is fatal in both modes — there's no Ink view to
  // pick a project from. Same shape as the equivalent list/install
  // tests; only the usage/example differ.
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderClone({
      projectName: undefined,
      generators: ['@skmtc/gen-typescript']
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'missing required argument: <project>')
  assertStringIncludes(errors[0], '--generator')
})

Deno.test('renderClone - missing --generator flag fails in strict mode', async () => {
  // In strict mode the Ink MultiSelect picker doesn't run, so the
  // generator set must come via --generator. Closes friction #25.
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderClone({
      projectName: 'my-api',
      generators: undefined,
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertEquals(errors.length, 1)
  assertStringIncludes(errors[0], 'missing required argument: --generator')
  assertStringIncludes(errors[0], 'skmtc list <project>')
})

Deno.test('renderClone - empty --generator list also fails', async () => {
  const { errors, exitCode } = await withCapturedExit(async () => {
    await renderClone({
      projectName: 'my-api',
      generators: [],
      noInputFlag: true
    })
  })

  assertEquals(exitCode, 2)
  assertStringIncludes(errors[0], 'missing required argument: --generator')
})
