/**
 * What the CLI loads. `deno run` prepares every module it can reach before
 * the first line runs, also behind an `import()` with a literal specifier
 * that the command never calls. So one import of `@skmtc/core`'s `mod.ts`
 * anywhere makes every command load the whole engine.
 *
 * The rule for the CLI is simpler than that: it imports nothing from a barrel
 * of core, types included: not `@skmtc/core` itself, and not a smaller one
 * such as `@skmtc/core/Anchors`. Each name comes from the entry point of its
 * own file, such as `@skmtc/core/ParseIssue`.
 *
 * These tests read `deno info`, which lists the imports of each module that
 * `mod.ts` reaches. It does not list generator source that the CLI writes as
 * text, which is not an import of the CLI. It also cannot see an `import()`
 * of a computed specifier, or a module that `mod.ts` does not reach, such as
 * a test.
 */

import { assert, assertEquals } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { toFileUrl } from '@std/path/to-file-url'
import * as v from 'valibot'

/** A directory beside this file as `deno info` names it: the real path, ending in a slash. */
const toDirectoryUrl = (relative: string): string =>
  `${toFileUrl(Deno.realPathSync(new URL(relative, import.meta.url))).href}/`

const cliUrl = toDirectoryUrl('..')
const coreUrl = toDirectoryUrl('../../core')

const resolved = v.optional(v.object({ specifier: v.optional(v.string()) }))

const denoInfo = v.object({
  roots: v.array(v.string()),
  redirects: v.optional(v.record(v.string(), v.string()), {}),
  modules: v.array(
    v.object({
      specifier: v.string(),
      error: v.optional(v.string()),
      dependencies: v.optional(
        v.array(
          v.object({
            /** The specifier as the source has it. */
            specifier: v.string(),
            // A type import has only `type`. A code import can have both.
            code: resolved,
            type: resolved,
            isDynamic: v.optional(v.boolean(), false)
          })
        ),
        []
      )
    })
  )
})

const toDenoInfo = async (entry: string) => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['info', '--json', entry],
    cwd: fromFileUrl(cliUrl),
    stdout: 'piped',
    stderr: 'piped'
  }).output()
  assert(output.success, `deno info failed: ${new TextDecoder().decode(output.stderr)}`)

  const { roots, redirects, modules } = v.parse(
    denoInfo,
    JSON.parse(new TextDecoder().decode(output.stdout))
  )
  // A module that did not load has no imports to check.
  assertEquals(
    modules.filter(({ specifier, error }) => specifier.startsWith(cliUrl) && error !== undefined),
    []
  )

  const toTarget = (specifier: string): string => {
    const redirect = redirects[specifier]
    return redirect === undefined ? specifier : toTarget(redirect)
  }

  return { roots, modules, toTarget }
}

/**
 * A `mod.ts` of core: the workspace's own, or one of a published version. An
 * `npm:` package has no files in the list, so each import of core from npm
 * counts as one.
 */
const isCoreBarrel = (target: string): boolean =>
  /^npm:\/?@skmtc\/core(@|\/|$)/.test(target) ||
  ((target.startsWith(coreUrl) || /^https?:\/\/[^/]+\/@skmtc\/core\//.test(target)) &&
    target.endsWith('/mod.ts'))

/** Each kind of terminal UI module. */
const terminalUi: Record<string, (target: string) => boolean> = {
  'an Ink or React package': target =>
    /^npm:\/?(ink|ink-[a-z-]+|@inkjs\/[a-z-]+|react|react-[a-z-]+)@/.test(target),
  'a file in components/': target => target.startsWith(`${cliUrl}components/`),
  'a file in prompt/': target => target.startsWith(`${cliUrl}prompt/`),
  'a .tsx file': target => target.endsWith('.tsx')
}

type ToReachedArgs = {
  /** The module to start from, relative to the CLI's directory. */
  entry: string
  /** Follow `import()` too, as `deno run` does when it prepares the modules. */
  followDynamic: boolean
}

/** Each module the entry reaches by code imports, with the path of imports to it. */
const toReached = async ({ entry, followDynamic }: ToReachedArgs): Promise<Map<string, string[]>> => {
  const { roots, modules, toTarget } = await toDenoInfo(entry)
  const dependencies = new Map(modules.map(module => [module.specifier, module.dependencies]))

  const reached = new Map(roots.map(root => [toTarget(root), [toTarget(root)]]))
  // A Map visits the entries that are added while it is read.
  for (const [specifier, path] of reached) {
    for (const { code, isDynamic } of dependencies.get(specifier) ?? []) {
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

Deno.test('no module of the CLI imports from a barrel of @skmtc/core, types included', async () => {
  const { modules, toTarget } = await toDenoInfo('mod.ts')
  const imports = modules
    .filter(({ specifier }) => specifier.startsWith(cliUrl))
    .flatMap(module =>
      module.dependencies.map(({ specifier, code, type }) => ({
        from: module.specifier.slice(cliUrl.length),
        specifier,
        targets: [code?.specifier, type?.specifier].flatMap(target =>
          target === undefined ? [] : [toTarget(target)]
        )
      }))
    )

  // The list has the CLI's type imports and the files they resolve to, so the
  // check below can fail on one.
  assert(
    imports.some(
      ({ from, targets }) =>
        from === 'lib/describe-worker.ts' && targets.includes(`${coreUrl}context/ParseIssue.ts`)
    )
  )

  // The target is what counts: a relative path, a URL or an alias in the import
  // map reaches a barrel too.
  assertEquals(
    imports.filter(({ specifier, targets }) => [specifier, ...targets].some(isCoreBarrel)),
    []
  )
})

Deno.test('mod.ts - no command reaches the mod.ts of @skmtc/core, also through import()', async () => {
  const reached = await toReached({ entry: 'mod.ts', followDynamic: true })

  // The walk went through an import() and into core, so the check below can fail.
  assert(reached.has(`${cliUrl}lib/generate-local.ts`))
  assert(reached.has(`${coreUrl}helpers/normalizeWorkspacePath.ts`))

  // Only the root: a file of core can import a smaller barrel of core itself.
  assertEquals(
    toPaths(
      reached,
      target =>
        target === `${coreUrl}mod.ts` ||
        /^https?:\/\/[^/]+\/@skmtc\/core\/[^/]+\/mod\.ts$/.test(target)
    ),
    []
  )
})

Deno.test('mod.ts - reaches each kind of terminal UI module, so the checks below can find one', async () => {
  const targets = [...(await toReached({ entry: 'mod.ts', followDynamic: true })).keys()]

  assertEquals(
    Object.entries(terminalUi)
      .filter(([, isMatch]) => !targets.some(isMatch))
      .map(([kind]) => kind),
    []
  )
})

for (const entry of ['commands/generate-switch.ts', 'lib/generate-local.ts']) {
  Deno.test(`${entry} - its static imports reach no terminal UI code`, async () => {
    const reached = await toReached({ entry, followDynamic: false })

    assert(reached.size > 1)
    assertEquals(
      toPaths(reached, target => Object.values(terminalUi).some(isMatch => isMatch(target))),
      []
    )
  })
}
