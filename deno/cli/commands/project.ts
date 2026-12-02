import { toHubOverlaysWarning } from '@/lib/config-overlays.ts'
import { printJsonResult } from '@/lib/project-config.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { Manager } from '@/lib/manager.ts'
import { failWithRecipe, resolveInputMode, resolveOutputFormat } from '@/lib/strict-mode.ts'
import {
  createHeadless,
  type CreateResult,
  rmHeadless,
  type RmResult,
  type SchemaStep
} from '@/lib/project-headless.ts'
import { resolveHubAuth } from '@/lib/hub-token.ts'
import { type HubEnv, toMissingTokenHint } from '@/lib/hub-env.ts'
import { collectProjectBaseFiles } from '@/commands/push.ts'

export const description =
  'Manage a hub project built from the local setup: `create` a new project, `rm` it.'

/**
 * Resolve the local source project: `--from`, else the single project in
 * .skmtc/. A folder that did not load still counts, so two folders always
 * need `--from`.
 */
function resolveFrom(skmtcRoot: SkmtcRoot, fromFlag: string | undefined): string | undefined {
  const explicit = fromFlag?.trim()
  if (explicit) return explicit
  const names = skmtcRoot.toProjectNames()
  return names.length === 1 ? names[0] : undefined
}

// --- create -----------------------------------------------------------------

type RenderCreateArgs = {
  skmtcRoot?: SkmtcRoot
  name: string | undefined
  from: string | undefined
  token: string | undefined
  env: HubEnv | undefined
  stackVersion?: string
  visibility?: string
  baseFiles?: boolean
  jsonFlag?: boolean
  noInputFlag?: boolean
}

const CREATE_USAGE = 'skmtc project create <name> [--from <project>] [--base-files]'
const CREATE_EXAMPLE = 'skmtc project create my-api-sandbox'

export const renderProjectCreate = async ({
  skmtcRoot: providedSkmtcRoot,
  name,
  from,
  token,
  env,
  stackVersion,
  visibility,
  baseFiles: baseFilesFlag,
  jsonFlag,
  noInputFlag
}: RenderCreateArgs) => {
  resolveInputMode({ noInputFlag, jsonFlag })

  if (name === undefined) {
    return failWithRecipe({
      command: 'project create',
      arg: '<name>',
      usage: CREATE_USAGE,
      example: CREATE_EXAMPLE,
      discover: 'Pick a slug for the new hub project, e.g. my-api-sandbox.'
    })
  }

  const {
    token: resolvedToken,
    origin: resolvedOrigin,
    env: resolvedEnv
  } = await resolveHubAuth({
    tokenFlag: token,
    envFlag: env
  })
  if (!resolvedToken) {
    return failWithRecipe({
      command: 'project create',
      arg: '--token',
      usage: CREATE_USAGE,
      example: CREATE_EXAMPLE,
      discover: toMissingTokenHint(resolvedEnv)
    })
  }

  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))
  const projectName = resolveFrom(skmtcRoot, from)
  if (projectName === undefined) {
    return failWithRecipe({
      command: 'project create',
      arg: '--from',
      usage: CREATE_USAGE,
      example: CREATE_EXAMPLE,
      discover: 'ls .skmtc/  (more than one project — pass --from <project>)'
    })
  }

  const baseFiles = baseFilesFlag
    ? await collectProjectBaseFiles(skmtcRoot, projectName)
    : undefined

  // On stderr, so that the result on stdout stays as it is.
  const overlaysWarning = toHubOverlaysWarning(
    skmtcRoot.lookupProject(projectName)?.clientJson.overlays
  )

  if (overlaysWarning !== undefined) {
    console.error(overlaysWarning)
  }

  const result = await createHeadless({
    skmtcRoot,
    projectName,
    name,
    token: resolvedToken,
    origin: resolvedOrigin,
    stackVersion,
    visibility: visibility === 'public' ? 'public' : 'private',
    baseFiles
  })

  printCreateResult(result, { format: resolveOutputFormat({ jsonFlag }) })
  Deno.exit(result.type === 'failed' ? 1 : 0)
}

const toSchemaStepText = (
  schemaStep: SchemaStep,
  api: { account: string; slug: string }
): string => {
  switch (schemaStep) {
    case 'registered':
      return 'registered from skmtc.config.json#source'
    case 'revision-added':
      return 'added a new revision from the local file'
    case 'unchanged':
      return 'unchanged (the hub already had this file)'
    case 'url-not-uploaded':
      return `not uploaded (URL source); bound the hub's latest revision of ${api.account}/${api.slug}, which may be older than the document at the URL now`
    case 'no-source':
      return `no skmtc.config.json#source; bound the hub's latest revision of ${api.account}/${api.slug}`
    default: {
      const _exhaustive: never = schemaStep
      throw new Error(`Unhandled schema step: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

export const printCreateResult = (
  result: CreateResult,
  { format }: { format: 'text' | 'json' }
): void => {
  if (format === 'json') {
    printJsonResult(result)
    return
  }
  switch (result.type) {
    case 'created': {
      console.log(`Created ${result.project.account}/${result.project.slug}`)
      console.log(`  origin: ${result.origin}`)
      console.log(`  stack: ${result.stack}`)
      console.log(
        `  api: ${result.api.account}/${result.api.slug}${
          result.apiRegistered ? ' (registered now)' : ''
        }`
      )
      console.log(`  schema: ${toSchemaStepText(result.schemaStep, result.api)}`)
      console.log(`  enrichments: ${result.enrichmentCount}`)
      if (result.baseFilesPushed !== undefined) {
        console.log(`  base files: ${result.baseFilesPushed}`)
      }
      if (result.remoteWritten) {
        console.log('  note: recorded project + api in skmtc.config.json')
      }
      if (result.url) console.log(`  project: ${result.url}`)
      return
    }
    case 'failed': {
      console.error(`Create failed for "${result.projectName}" at ${result.stage}:`)
      console.error(`  ${result.reason}`)
      return
    }
    default: {
      const _exhaustive: never = result
      throw new Error(`Unhandled create result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

// --- rm ---------------------------------------------------------------------

type RenderRmArgs = {
  skmtcRoot?: SkmtcRoot
  name: string | undefined
  from: string | undefined
  token: string | undefined
  env: HubEnv | undefined
  jsonFlag?: boolean
  noInputFlag?: boolean
}

const RM_USAGE = 'skmtc project rm <name> [--from <project>]'
const RM_EXAMPLE = 'skmtc project rm my-api-sandbox'

export const renderProjectRm = async ({
  skmtcRoot: providedSkmtcRoot,
  name,
  from,
  token,
  env,
  jsonFlag,
  noInputFlag
}: RenderRmArgs) => {
  resolveInputMode({ noInputFlag, jsonFlag })

  if (name === undefined) {
    return failWithRecipe({
      command: 'project rm',
      arg: '<name>',
      usage: RM_USAGE,
      example: RM_EXAMPLE,
      discover: 'The project slug to delete.'
    })
  }

  const {
    token: resolvedToken,
    origin: resolvedOrigin,
    env: resolvedEnv
  } = await resolveHubAuth({
    tokenFlag: token,
    envFlag: env
  })
  if (!resolvedToken) {
    return failWithRecipe({
      command: 'project rm',
      arg: '--token',
      usage: RM_USAGE,
      example: RM_EXAMPLE,
      discover: `${toMissingTokenHint(resolvedEnv)} Deleting needs the admin:resource scope.`
    })
  }

  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))
  const projectName = resolveFrom(skmtcRoot, from)
  if (projectName === undefined) {
    return failWithRecipe({
      command: 'project rm',
      arg: '--from',
      usage: RM_USAGE,
      example: RM_EXAMPLE,
      discover: 'ls .skmtc/  (no project, or more than one: pass --from <project>)'
    })
  }

  const result = await rmHeadless({
    skmtcRoot,
    projectName,
    name,
    token: resolvedToken,
    origin: resolvedOrigin
  })

  printRmResult(result, { format: resolveOutputFormat({ jsonFlag }) })
  Deno.exit(result.type === 'failed' ? 1 : 0)
}

export const printRmResult = (result: RmResult, { format }: { format: 'text' | 'json' }): void => {
  if (format === 'json') {
    printJsonResult(result)
    return
  }
  switch (result.type) {
    case 'removed': {
      console.log(
        result.existed
          ? `Removed ${result.project.account}/${result.project.slug}`
          : `${result.project.account}/${result.project.slug} already gone — nothing to do.`
      )
      return
    }
    case 'failed': {
      console.error(`Remove failed for "${result.projectName}" at ${result.stage}:`)
      console.error(`  ${result.reason}`)
      return
    }
    default: {
      const _exhaustive: never = result
      throw new Error(`Unhandled rm result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
