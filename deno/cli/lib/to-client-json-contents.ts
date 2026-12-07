import { basename } from '@std/path/basename'
import { skmtcClientConfig } from '@skmtc/core/Settings'
import { parseOrExplain } from '@/lib/parse-or-explain.ts'
import { reportConfigDeprecations, toConfigLocation } from '@/lib/project-config.ts'
import { toConfigOverlays } from '@/lib/config-overlays.ts'
import { assertNoEjectedFiles } from '@/lib/config-ejected.ts'

type ReadConfig = { config: unknown; context: string }

/** The JSON of the config file, with the name the file has in an error. */
const readConfig = (projectPath: string): ReadConfig | undefined => {
  try {
    const location = toConfigLocation(projectPath)
    const config: unknown = JSON.parse(Deno.readTextFileSync(location.path))

    reportConfigDeprecations({ projectPath, location, config })

    return { config, context: `${basename(location.path)} at ${location.path}` }
  } catch (_error) {
    return undefined
  }
}

/**
 * The config of the project at `projectPath`, with its `overlays`;
 * `undefined` when it has none, or it does not parse.
 *
 * Throws a `ConfigValidationError` for `overlays` that is not a list of
 * strings. A run that reads the config as if it had none would generate
 * with no overlays and say nothing. Throws one too for a path in
 * `settings.ejected`: see `assertNoEjectedFiles`.
 */
export const toClientJsonContents = (projectPath: string) => {
  const read = readConfig(projectPath)

  if (read === undefined) {
    return undefined
  }

  const overlays = toConfigOverlays(read.config, read.context)

  const contents = toParsedConfig(read)

  if (contents === undefined) {
    return undefined
  }

  assertNoEjectedFiles(read.config, read.context)

  return { ...contents, overlays }
}

const toParsedConfig = ({ config, context }: ReadConfig) => {
  try {
    return parseOrExplain(skmtcClientConfig, config, context)
  } catch (_error) {
    return undefined
  }
}
