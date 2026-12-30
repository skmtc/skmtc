/**
 * Headless install path — the data-mutation part of `skmtc install`
 * without any Ink rendering. Strict mode invokes this directly; the
 * interactive Ink view delegates to it after collecting any missing
 * arguments via prompts.
 */

import type { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { bundleHeadless, type BundleHeadlessResult } from '@/lib/bundle-headless.ts'
import { type ConfigSchemaSync, syncProjectConfigSchema } from '@/lib/config-schema.ts'
import type { CompletedStack } from '@/lib/complete-stack.ts'

type InstallHeadlessArgs = {
  skmtcRoot: SkmtcRoot
  projectName: string
  generators: string[]
  /**
   * Override for the post-install rebundle — tests stub this to keep
   * the install assertions free of the `deno bundle` subprocess.
   */
  bundleFn?: typeof bundleHeadless
  /** Makes the schema of the config after the build. Tests pass their own. */
  syncConfigSchemaFn?: typeof syncProjectConfigSchema
}

export type InstallHeadlessResult = CompletedStack & {
  projectName: string
  /** The generators that the command names. */
  installed: string[]
  /**
   * Result of the post-install rebundle. Always `type: 'bundled'`.
   * Building here confirms the new generator bundles before the
   * command reports success — the install-side counterpart to
   * `cloneHeadless`. (`generate` builds the bundle again when its
   * inputs changed.)
   */
  bundle: BundleHeadlessResult
  /**
   * What the command did to the JSON Schema of the config. `undefined` when
   * the config names no `source`.
   */
  configSchema: ConfigSchemaSync | undefined
}

/** The `jsr:` module name for a generator given with or without the prefix. */
export const toJsrModuleName = (generator: string): string =>
  generator.startsWith('jsr:') ? generator : `jsr:${generator}`

export const installHeadless = async ({
  skmtcRoot,
  projectName,
  generators,
  bundleFn = bundleHeadless,
  syncConfigSchemaFn = syncProjectConfigSchema
}: InstallHeadlessArgs): Promise<InstallHeadlessResult> => {
  const project = skmtcRoot.findProject(projectName)

  // One call, so every generator's core is checked before anything is
  // written, and a failed build puts every file back.
  const { added, stillSkipped, built } = await project.installGenerators({
    moduleNames: generators.map(toJsrModuleName),
    build: () => bundleFn({ skmtcRoot, projectName })
  })

  const configSchema = await syncConfigSchemaFn({ project, bundlePath: built.bundlePath })

  return {
    projectName,
    installed: generators,
    added,
    stillSkipped,
    bundle: built,
    configSchema
  }
}
