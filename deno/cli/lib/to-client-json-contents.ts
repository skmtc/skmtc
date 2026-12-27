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
 * `undefined` when it has none, or the file is not JSON.
 *
 * Throws a `ConfigValidationError` for a config that is not valid. A run that
 * reads it as if there was none would leave out every setting, write the files
 * to another folder than `basePath`, and say nothing. Throws one too for a path
 * in `settings.ejected`: see `assertNoEjectedFiles`.
 */
export const toClientJsonContents = (projectPath: string) => {
  const read = readConfig(projectPath)

  if (read === undefined) {
    return undefined
  }

  const overlays = toConfigOverlays(read.config, read.context)

  const contents = parseOrExplain(skmtcClientConfig, read.config, read.context)

  assertNoEjectedFiles(read.config, read.context)

  return { ...contents, overlays }
}
