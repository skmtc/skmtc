import { formatGenerated } from '@/lib/format-generated.ts'
import { GenerateArtifacts } from '@/lib/generate-artifacts.ts'
import { writeGeneratedFiles } from '@/lib/write-generated-files.ts'
import { writeLogLines } from '@/lib/write-log-lines.ts'
import type { ClientSettings } from '@skmtc/core/Settings'
import type { Project } from '@/lib/project.ts'
import type { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { toGenerationStats } from '@/lib/generationStats.ts'
import type { FileType } from '@/lib/types.ts'
import {
  CONFIG_SCHEMA_REF,
  ensureConfigSchemaRef,
  syncConfigSchema
} from '@/lib/config-schema.ts'

type GenerateArgs = {
  project: Project
  bundlePath: string
  skmtcRoot: SkmtcRoot
  schemaContents: string
  /**
   * File type of the schema source. Drives which parser the worker
   * runs over `schemaContents`.
   */
  fileType: FileType
  clientSettings: ClientSettings | undefined
  /**
   * When set (from `skmtc.config.json#serverUrl`), generate against this deployed
   * stack server over HTTP instead of the local `bundle.js`.
   */
  stackUrl?: string
  /** `true` from `--count-tokens`: count the GPT tokens of the output into `stats.tokens`. */
  countTokens?: boolean
  /** Makes the JSON Schema of the config again. Tests pass their own. */
  syncConfigSchemaFn?: typeof syncConfigSchema
}

export const generate = async ({
  project,
  bundlePath,
  skmtcRoot,
  schemaContents,
  fileType,
  clientSettings,
  stackUrl,
  countTokens,
  syncConfigSchemaFn = syncConfigSchema
}: GenerateArgs) => {
  try {
    // As `generateLocal` does: the schema of the config, before the run. This
    // path has the config open as `ClientJson`, which must learn of the
    // `$schema` key, or its write at cleanup could put the old file back.
    if (!stackUrl) {
      const projectPath = project.toPath()
      const configSchema = await syncConfigSchemaFn({
        projectPath,
        bundlePath,
        schemaContents,
        fileType,
        clientSettings
      })

      if (configSchema.type === 'created' && (await ensureConfigSchemaRef(projectPath))) {
        project.clientJson.schemaRef = CONFIG_SCHEMA_REF
      }
    }

    const generated = await GenerateArtifacts.generateWithWorker({
      bundlePath,
      schemaContents,
      fileType,
      clientSettings,
      stackUrl
    })

    const { artifacts, manifest, logs } = await formatGenerated({ generated, clientSettings })

    const manifestPath = project.toManifestPath()

    writeGeneratedFiles({
      manifestPath,
      artifacts,
      manifest,
      clientSettings
    })

    writeLogLines({ manifestPath, logs })

    const stats = await toGenerationStats({ manifest, artifacts, countTokens })

    await skmtcRoot.manager.cleanup()

    return stats
  } catch (error) {
    console.error(error instanceof Error ? error : 'Failed to generate artifacts')

    // Sentry.captureException(error)

    // await Sentry.flush()

    await skmtcRoot.manager.cleanup()

    throw error
  }
}
