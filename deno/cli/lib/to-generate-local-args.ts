import { toProjectPath } from '@/lib/to-project-path.ts'
import { toRunOverlays, toSchemaContents } from '@/lib/to-schema-contents.ts'
import { toClientJsonContents } from '@/lib/to-client-json-contents.ts'
import { toManifestPath } from '@/lib/to-manifest-path.ts'

type ToGenerateLocalArgsArgs = {
  projectName: string
  schemaSourceString: string | undefined
  watch: boolean | undefined
  /** The `--overlay` flags. When there is one, it is used and `overlays` of the config is not. */
  overlays?: string[]
}

export const toGenerateLocalArgs = async ({
  projectName,
  schemaSourceString,
  overlays: overlayFlags
}: ToGenerateLocalArgsArgs) => {
  const projectPath = toProjectPath(projectName)

  const clientJsonContents = toClientJsonContents(projectPath)

  const overlays = toRunOverlays({ flags: overlayFlags, config: clientJsonContents?.overlays })

  if (schemaSourceString) {
    const schemaContents = await toSchemaContents(schemaSourceString, { overlays })

    return {
      manifestPath: toManifestPath(projectPath),
      projectPath,
      schemaContents: schemaContents.contents,
      fileType: schemaContents.fileType,
      clientSettings: clientJsonContents?.settings,
      stackUrl: clientJsonContents?.serverUrl,
      schemaSource: schemaSourceString
    }
  }

  if (!clientJsonContents?.source) {
    return undefined
  }

  const schemaContents = await toSchemaContents(clientJsonContents.source, { overlays })

  if (!schemaContents) {
    return undefined
  }

  return {
    manifestPath: toManifestPath(projectPath),
    projectPath,
    schemaContents: schemaContents.contents,
    fileType: schemaContents.fileType,
    clientSettings: clientJsonContents.settings,
    stackUrl: clientJsonContents.serverUrl,
    schemaSource: clientJsonContents.source
  }
}
