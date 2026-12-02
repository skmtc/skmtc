import { basename } from '@std/path/basename'
import { skmtcClientConfig } from '@skmtc/core/Settings'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'
import { reportConfigDeprecations, toConfigLocation } from '@/lib/project-config.ts'
import { toConfigOverlays } from '@/lib/config-overlays.ts'

/**
 * The config of the project at `projectPath`, with its `overlays`;
 * `undefined` when it has none, or it does not parse.
 */
export const toClientJsonContents = (projectPath: string) => {
  try {
    const location = toConfigLocation(projectPath)
    const config: unknown = JSON.parse(Deno.readTextFileSync(location.path))

    reportConfigDeprecations({ projectPath, location, config })

    const context = `${basename(location.path)} at ${location.path}`

    return {
      ...parseOrExplain(skmtcClientConfig, config, context),
      overlays: toConfigOverlays(config, context)
    }
  } catch (_error) {
    return undefined
  }
}
