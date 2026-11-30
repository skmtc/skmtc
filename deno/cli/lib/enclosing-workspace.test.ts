import { assertEquals } from '@std/assert/equals'
import { join } from '@std/path/join'
import { toFileUrl } from '@std/path/to-file-url'
import { findEnclosingWorkspace } from '@/lib/enclosing-workspace.ts'

type AppArgs = {
  root: unknown
  contents?: { imports?: Record<string, string>; workspace?: string[] }
}

/** The workspace that a project in `.skmtc/api` finds, and the URL of its app. */
const findInApp = async ({ root, contents = {} }: AppArgs) => {
  const directory = await Deno.makeTempDir({ prefix: 'enclosing-workspace-' })
  const projectPath = join(directory, '.skmtc', 'api')

  try {
    await Deno.mkdir(projectPath, { recursive: true })
    await Deno.mkdir(join(directory, 'lib'))
    await Deno.writeTextFile(join(directory, 'deno.json'), JSON.stringify(root))
    await Deno.writeTextFile(
      join(directory, 'lib', 'deno.json'),
      JSON.stringify({ name: '@app/lib', exports: './mod.ts', imports: { own: './own.ts' } })
    )

    return {
      url: toFileUrl(`${directory}/`).href,
      lockPath: join(directory, 'deno.lock'),
      workspace: await findEnclosingWorkspace({ projectPath, contents })
    }
  } finally {
    await Deno.remove(directory, { recursive: true })
  }
}

Deno.test('findEnclosingWorkspace - finds a project that a path, a pattern or an object names', async () => {
  for (const workspace of [['.skmtc/api'], ['./.skmtc/*'], { members: ['./.skmtc/api'] }]) {
    const found = await findInApp({ root: { workspace } })
    assertEquals(found.workspace?.lockPath, found.lockPath)
  }
})

Deno.test('findEnclosingWorkspace - none when Deno ignores the one around the project', async () => {
  const notListed = [['./lib'], ['./.skmtc/*', '!./.skmtc/api'], { members: [] }]
  for (const workspace of notListed) {
    assertEquals((await findInApp({ root: { workspace } })).workspace, undefined)
  }
  assertEquals((await findInApp({ root: {} })).workspace, undefined)

  const ownRoot = await findInApp({
    root: { workspace: ['./.skmtc/api'] },
    contents: { workspace: ['./gen-a'] }
  })
  assertEquals(ownRoot.workspace, undefined)
})

Deno.test('findEnclosingWorkspace - the project wins over the root, and each path is a URL', async () => {
  const { workspace, url } = await findInApp({
    root: {
      workspace: ['./.skmtc/api', './lib'],
      imports: { helper: './helper.ts', shared: 'jsr:@acme/shared@1' },
      scopes: { './old/': { helper: './old.ts' } }
    }
  })

  assertEquals(
    workspace?.toConfig({ shared: 'jsr:@acme/shared@2', '@acme/gen-a': './gen-a/mod.ts' }),
    {
      imports: {
        '@app/lib': `${url}lib/mod.ts`,
        helper: `${url}helper.ts`,
        shared: 'jsr:@acme/shared@2',
        '@acme/gen-a': `${url}.skmtc/api/gen-a/mod.ts`
      },
      scopes: {
        [`${url}old/`]: { helper: `${url}old.ts` },
        [`${url}lib/`]: { own: `${url}lib/own.ts` }
      }
    }
  )
})
