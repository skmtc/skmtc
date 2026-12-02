import type { Project } from '@/lib/project.ts'
import { toSchemaContents } from '@/lib/to-schema-contents.ts'
import { describeWithWorker, type DescribeResponse } from '@/lib/describe-worker.ts'

/** Describe result plus the project it was computed for. */
export type DescribeResult = DescribeResponse & {
  projectName: string
}

type ReadDescribeSchemaArgs = {
  project: Project
  /** Explicit schema override; falls back to `skmtc.config.json#source`. */
  schemaSourceString: string | undefined
}

/**
 * The schema that `describe` reads: the source, after the `overlays` of the
 * project config. `commands/describe.ts` reads it before it builds the
 * bundle, so a schema or an overlay that cannot be read costs no build.
 */
export const readDescribeSchema = ({ project, schemaSourceString }: ReadDescribeSchemaArgs) =>
  toSchemaContents(schemaSourceString ?? project.clientJson.contents?.source ?? '', {
    overlays: project.clientJson.overlays
  })

type DescribeHeadlessArgs = {
  project: Project
  /** Explicit schema override; falls back to `skmtc.config.json#source`. */
  schemaSourceString: string | undefined
  /** URL of the `bundle.js` the caller has just built (see `createBundle`). */
  bundlePath: string
  /** The schema, when the caller read it already: see `readDescribeSchema`. */
  schema?: Awaited<ReturnType<typeof readDescribeSchema>>
}

/**
 * Run the read-only `DESCRIBE` pass for a project: load the schema, then
 * spawn the project bundle to compute supported subjects, enrichment
 * descriptors, and enrichment defaults — the metadata a preview rail
 * needs, in the same shapes the hub runner produces.
 *
 * The caller builds the bundle and validates that a schema source is
 * present (see `commands/describe.ts`).
 */
export const describeHeadless = async ({
  project,
  schemaSourceString,
  bundlePath,
  schema: providedSchema
}: DescribeHeadlessArgs): Promise<DescribeResult> => {
  const schemaContents = providedSchema ?? (await readDescribeSchema({ project, schemaSourceString }))

  const result = await describeWithWorker({
    schemaContents: schemaContents.contents,
    fileType: schemaContents.fileType,
    clientSettings: project.clientJson.contents?.settings,
    bundlePath
  })

  return { projectName: project.name, ...result }
}
