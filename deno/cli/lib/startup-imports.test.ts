/**
 * What the CLI loads. `deno run` prepares every module it can reach before
 * the first line runs, also behind an `import()` with a literal specifier
 * that the command never calls. So one import of `@skmtc/core`'s `mod.ts`
 * anywhere makes every command load the whole engine.
 *
 * The rule for the CLI is simpler than that: it imports nothing from
 * `@skmtc/core` itself, types included. Each name comes from the entry point
 * of its own file, such as `@skmtc/core/ParseIssue`. Generator source that the
 * CLI writes as text is not an import of the CLI, and `deno info` does not
 * list it.
 */

import { assert, assertEquals } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import * as v from 'valibot'

const cliDirectory = fromFileUrl(new URL('..', import.meta.url))

const denoInfo = v.object({
  roots: v.array(v.string()),
  redirects: v.optional(v.record(v.string(), v.string()), {}),
  modules: v.array(
    v.object({
      specifier: v.string(),
      dependencies: v.optional(
        v.array(
          v.object({
            /** The specifier as the source has it. */
            specifier: v.string(),
            // Absent when only a type import names the module.
            code: v.optional(v.object({ specifier: v.optional(v.string()) })),
            isDynamic: v.optional(v.boolean(), false)
          })
        ),
        []
      )
    })
  )
})

type ToReachedArgs = {
  /** The module to start from, relative to the CLI's directory. */
  entry: string
  /** Follow `import()` too, as `deno run` does when it prepares the modules. */
  followDynamic: boolean
}

const toDenoInfo = async (entry: string): Promise<v.InferOutput<typeof denoInfo>> => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['info', '--json', entry],
    cwd: cliDirectory,
    stdout: 'piped',
    stderr: 'null'
  }).output()

  return v.parse(denoInfo, JSON.parse(new TextDecoder().decode(output.stdout)))
}

/** Each module the entry reaches by code imports, with the path of imports to it. */
const toReached = async ({ entry, followDynamic }: ToReachedArgs): Promise<Map<string, string[]>> => {
  const info = await toDenoInfo(entry)

  const modules = new Map(info.modules.map(module => [module.specifier, module.dependencies]))
  const toTarget = (specifier: string): string => {
    const redirect = info.redirects[specifier]
    return redirect === undefined ? specifier : toTarget(redirect)
  }

  const reached = new Map(info.roots.map(root => [toTarget(root), [toTarget(root)]]))
  // A Map visits the entries that are added while it is read.
  for (const [specifier, path] of reached) {
    for (const { code, isDynamic } of modules.get(specifier) ?? []) {
      if (code?.specifier === undefined || (isDynamic && !followDynamic)) continue

      const target = toTarget(code.specifier)
      if (!reached.has(target)) {
        reached.set(target, [...path, target])
      }
    }
  }

  return reached
}

const toPaths = (reached: Map<string, string[]>, isMatch: (specifier: string) => boolean): string[] =>
  [...reached].filter(([specifier]) => isMatch(specifier)).map(([, path]) => path.join('\n  -> '))

Deno.test('no module of the CLI imports from @skmtc/core itself, types included', async () => {
  const { modules } = await toDenoInfo('mod.ts')
  const imports = modules
    .filter(({ specifier }) => specifier.startsWith('file:') && specifier.includes('/cli/'))
    .flatMap(module => module.dependencies.map(({ specifier }) => ({ from: module.specifier, specifier })))

  // The list has the CLI's type imports, so the check below can fail on one.
  assert(
    imports.some(
      ({ from, specifier }) =>
        from.endsWith('/cli/lib/describe-worker.ts') && specifier === '@skmtc/core/ParseIssue'
    )
  )

  assertEquals(
    imports.filter(({ specifier }) => /^(jsr:\/?)?@skmtc\/core(@[^/]*)?$/.test(specifier)),
    []
  )
})

Deno.test('mod.ts - no command reaches the mod.ts of @skmtc/core, also through import()', async () => {
  const reached = await toReached({ entry: 'mod.ts', followDynamic: true })

  // The walk went through an import() and into core, so the check below can fail.
  assert([...reached.keys()].some(specifier => specifier.endsWith('/cli/lib/generate-local.ts')))
  assert([...reached.keys()].some(specifier => specifier.endsWith('/core/helpers/normalizeWorkspacePath.ts')))

  // The workspace's own core, or a published one (jsr.io/@skmtc/core/<version>/mod.ts).
  assertEquals(
    toPaths(reached, specifier => /\/core\/(\d[^/]*\/)?mod\.ts$/.test(specifier)),
    []
  )
})

for (const entry of ['commands/generate-switch.ts', 'lib/generate-local.ts']) {
  Deno.test(`${entry} - its static imports reach no terminal UI code`, async () => {
    const reached = await toReached({ entry, followDynamic: false })

    assert(reached.size > 1)
    assertEquals(
      toPaths(
        reached,
        specifier =>
          /^npm:\/?(ink|ink-[a-z-]+|@inkjs\/[a-z-]+|react|react-[a-z-]+)@/.test(specifier) ||
          /\/cli\/(components|prompt)\//.test(specifier) ||
          specifier.endsWith('.tsx')
      ),
      []
    )
  })
}
