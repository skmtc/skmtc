/**
 * What the `install-headless*.test.ts` files share: the two fixture
 * generators, an install with the build replaced, and readers of what an
 * install left on disk. The tests are in several files so that
 * `deno task test:cli` can run them side by side.
 */
import { join } from '@std/path/join'
import { installHeadless, type InstallHeadlessResult } from '@/lib/install-headless.ts'
import type { BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import type { StackProject } from '@/tests/mocks/stack-registry.mock.ts'

/**
 * Stub for the post-install rebundle. The real `bundleHeadless` runs
 * `deno bundle` in a subprocess; these tests assert the install-side
 * behavior only, so the bundle step is dependency-injected out.
 */
export const stubBundleFn = ({ projectName }: { projectName: string }): Promise<BundleHeadlessResult> =>
  Promise.resolve({
    type: 'bundled',
    projectName,
    bundlePath: `.skmtc/${projectName}/bundle.js`
  })

export const needsB = { id: '@acme/gen-a', inserts: { '@acme/gen-b': '0.1.0' } }
export const genB = { id: '@acme/gen-b' }

/** Installs in a new command, with the build replaced. */
export const install = async (
  { openRoot, projectName }: StackProject,
  generators: string[]
): Promise<InstallHeadlessResult> =>
  await installHeadless({
    skmtcRoot: await openRoot(),
    projectName,
    generators,
    bundleFn: stubBundleFn
  })

export type InstalledState = {
  imports: Record<string, string>
  skip: unknown
}

/** What the two files on disk say. */
export const readState = async ({ projectPath }: StackProject): Promise<InstalledState> => {
  const denoJson = JSON.parse(await Deno.readTextFile(join(projectPath, 'deno.json')))
  const config = JSON.parse(
    await Deno.readTextFile(join(projectPath, '.settings', 'skmtc.config.json'))
  )
  return { imports: denoJson.imports, skip: config.settings.skip }
}

/** The versions of a package whose code is in the project's `bundle.js`. */
export const readBundledVersions = async (projectPath: string, packageName: string): Promise<string[]> => {
  const bundle = await Deno.readTextFile(join(projectPath, 'bundle.js'))
  // `deno bundle` names each module that it includes: `// deno:<url>`.
  const markers = bundle.matchAll(new RegExp(`^// .*/${packageName}/([^/]+)/`, 'gm'))
  return Array.from(new Set(Array.from(markers, ([, version]) => version))).sort()
}

export const ranged = (id: string) => ({ id, inserts: { '@acme/gen-b': '^0.1.0' } })
