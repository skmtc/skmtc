/**
 * Headless `project create` / `project rm` — manage a hub project built from the
 * local setup.
 *
 * `create <name>` is **create-only** (never updates an existing project — that's
 * `push`, which confirms before overwriting). It composes existing hub endpoints:
 *   1. Stack  — `deno.json#name` (must already be deployed via `skmtc deploy`).
 *   2. API    — `skmtc.config.json#api` if set, adding a file `skmtc.config.json#source` to it
 *               as a revision (a no-op when unchanged; a URL source is not
 *               uploaded); else register `skmtc.config.json#source` (a file as
 *               a new API, a URL through `/v1/apis/import`) and write the resulting
 *               `@account/slug` back into `skmtc.config.json#api`. The result's
 *               `schemaStep` names which branch ran.
 *   3. Project — `POST /v1/projects` binding the two. A 409 means it already
 *               exists → we STOP (no silent overwrite).
 *   4. Seed    — `PUT …/client-config` (+ `…/preview/base-files` with --base-files).
 *
 * `rm <name>` deletes the project (`admin:resource` scope).
 *
 * A schema file goes to the hub through an upload URL, and
 * `/v1/apis/publish/from-upload` publishes it (`@/lib/schema-upload.ts`).
 */

import { join } from '@std/path/join'
import type { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { parseScopedName, toScopedPath } from '@/lib/scoped-name.ts'
import { toAbsoluteRootPath } from '@/lib/to-root-path.ts'
import { toClientConfigBody } from '@/lib/push-headless.ts'
import {
  publishSchemaUpload,
  type PublishSchemaUploadBody,
  storeSchemaUpload
} from '@/lib/schema-upload.ts'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const arrayLen = (value: unknown): number => (Array.isArray(value) ? value.length : 0)

type Scoped = { account: string; slug: string }

/** Read the project root `deno.json#name` (the stack's package name). */
async function readStackName(projectPath: string): Promise<string | undefined> {
  try {
    const parsed: unknown = JSON.parse(await Deno.readTextFile(join(projectPath, 'deno.json')))
    return isObject(parsed) && typeof parsed.name === 'string' ? parsed.name : undefined
  } catch {
    return undefined
  }
}

/**
 * Resolve the new project's `@account/slug` from the `<name>` arg: a bare slug
 * inherits the stack's account, a scoped `@account/slug` is used verbatim.
 */
function resolveNewProject(name: string, stackAccount: string): Scoped | undefined {
  if (name.includes('/')) return parseScopedName(name) ?? undefined
  const slug = name.trim()
  return slug ? { account: stackAccount, slug } : undefined
}

type CreateArgs = {
  skmtcRoot: SkmtcRoot
  projectName: string
  name: string
  token: string
  origin: string
  /** Exact stack version to pin; defaults to `latest`. */
  stackVersion?: string
  visibility?: 'public' | 'private'
  baseFiles?: Record<string, string>
}

/**
 * What step 2 did with `skmtc.config.json#source`:
 * - `registered`: no `skmtc.config.json#api`; the source was registered as a new API.
 * - `revision-added`: the file was added to `skmtc.config.json#api` as a new revision.
 * - `unchanged`: the hub already had the file (`deduped`).
 * - `url-not-uploaded`: a URL source; the project binds the API's latest revision.
 * - `no-source`: no `skmtc.config.json#source`; the project binds the API's latest revision.
 */
export type SchemaStep =
  | 'registered'
  | 'revision-added'
  | 'unchanged'
  | 'url-not-uploaded'
  | 'no-source'

export type CreateResult =
  | {
      type: 'created'
      projectName: string
      project: Scoped
      origin: string
      stack: string
      api: Scoped
      /** Whether the API was registered now (vs taken from skmtc.config.json#api). */
      apiRegistered: boolean
      schemaStep: SchemaStep
      enrichmentCount: number
      baseFilesPushed?: number
      /** Whether `api`/`project` were written back into skmtc.config.json. */
      remoteWritten: boolean
      url?: string
    }
  | {
      type: 'failed'
      projectName: string
      reason: string
      stage: 'read' | 'stack' | 'api' | 'create' | 'seed'
    }

const fail = (
  projectName: string,
  reason: string,
  stage: 'read' | 'stack' | 'api' | 'create' | 'seed'
): CreateResult => ({ type: 'failed', projectName, reason, stage })

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const isUrlSource = (source: string): boolean => /^https?:\/\//i.test(source)

/**
 * Read a file `skmtc.config.json#source` from the workspace root, with the filename
 * the hub reads to tell JSON from YAML.
 */
async function readSchemaFile(
  source: string
): Promise<{ bytes: Uint8Array<ArrayBuffer>; filename: string } | { error: string }> {
  const path = join(toAbsoluteRootPath(), source)
  const bytes = await Deno.readFile(path).catch(() => null)
  if (bytes === null) {
    return { error: `cannot read schema source "${source}" (${path})` }
  }
  // Both separators: a Windows-style `schemas\api.json` has no `/`.
  const filename = source.split(/[\\/]/).pop() || 'schema.json'
  return { bytes, filename }
}

type SchemaFile = {
  bytes: Uint8Array<ArrayBuffer>
  filename: string
}

type SendSchemaFileArgs = {
  file: SchemaFile
  origin: string
  token: string
  /** The publish of the upload, without its ID. */
  destination: Omit<PublishSchemaUploadBody, 'uploadId'>
}

/**
 * Send a schema file through an upload URL and publish the upload. The
 * answer is that of the step the hub refused, or that of the publish.
 */
const sendSchemaFile = async ({
  file,
  origin,
  token,
  destination
}: SendSchemaFileArgs): Promise<Response> => {
  const stored = await storeSchemaUpload({ origin, token, ...file })

  if (stored.type === 'refused') return stored.response

  return await publishSchemaUpload({
    origin,
    token,
    body: { uploadId: stored.uploadId, ...destination }
  })
}

type RegisterSchemaFileArgs = {
  file: SchemaFile
  owner: string
  origin: string
  token: string
}

/**
 * Make a new API from a schema file. No slug: the hub makes one from the
 * title of the document. The API is public, as the route that took the file
 * itself made it.
 *
 * When the owner already has an API with these bytes, the hub answers with
 * that API, but only when the visibility matches: a private one gives a 409.
 * `skmtc api publish` makes an API private, so that case is usual. The same
 * upload is then published as private, and the hub answers with the API.
 */
const registerSchemaFile = async ({
  file,
  owner,
  origin,
  token
}: RegisterSchemaFileArgs): Promise<Response> => {
  const stored = await storeSchemaUpload({ origin, token, ...file })

  if (stored.type === 'refused') return stored.response

  const publishAs = (visibility: 'public' | 'private'): Promise<Response> =>
    publishSchemaUpload({
      origin,
      token,
      body: { uploadId: stored.uploadId, owner, visibility, mode: 'publish' }
    })

  const published = await publishAs('public')

  if (published.status !== 409) return published

  return await publishAs('private')
}

/** Register `skmtc.config.json#source` as a hub API; returns its `@account/slug`. */
async function registerSchema(
  source: string,
  owner: string,
  origin: string,
  token: string
): Promise<{ api: Scoped } | { error: string }> {
  const headers = { authorization: `Bearer ${token}` }
  const file = isUrlSource(source) ? null : await readSchemaFile(source)
  if (file && 'error' in file) return file
  try {
    const res = file
      ? await registerSchemaFile({ file, owner, origin, token })
      : await fetch(`${origin}/v1/apis/import`, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ url: source, owner })
        })
    if (!res.ok) {
      const text = await res.text()
      return {
        error: `schema register failed (${res.status}): ${text.slice(0, 300)}`
      }
    }
    const body: unknown = await res.json()
    const api = isObject(body) ? body.api : undefined
    const ownerHandle = isObject(api) && isObject(api.owner) ? api.owner.handle : undefined
    const slug = isObject(api) ? api.slug : undefined
    if (typeof ownerHandle !== 'string' || typeof slug !== 'string') {
      return {
        error: 'schema registered but the response had no api owner/slug'
      }
    }
    return { api: { account: ownerHandle, slug } }
  } catch (err) {
    return { error: `schema register failed: ${errorMessage(err)}` }
  }
}

/**
 * Add the local schema to an existing hub API as a revision, so the new project
 * binds the current local schema. Content-addressed on the hub, so an unchanged
 * schema is a no-op (`deduped`), reported as `unchanged`. File sources only — a
 * URL-sourced API gets new revisions through a refetch of its source, not an
 * upload, so a URL source returns `url-not-uploaded` without contacting the hub.
 * A 201 body without `deduped: true` counts as `revision-added`.
 */
async function uploadSchemaRevision(
  source: string,
  api: Scoped,
  origin: string,
  token: string
): Promise<{ step: 'revision-added' | 'unchanged' | 'url-not-uploaded' } | { error: string }> {
  if (isUrlSource(source)) return { step: 'url-not-uploaded' }
  const file = await readSchemaFile(source)
  if ('error' in file) return file
  try {
    const res = await sendSchemaFile({
      file,
      origin,
      token,
      destination: { owner: api.account, slug: api.slug, mode: 'revision' }
    })
    if (!res.ok) {
      const text = await res.text()
      return { error: `schema revision upload failed (${res.status}): ${text.slice(0, 300)}` }
    }
    const body: unknown = await res.json().catch(() => null)
    return { step: isObject(body) && body.deduped === true ? 'unchanged' : 'revision-added' }
  } catch (err) {
    return { error: `schema revision upload failed: ${errorMessage(err)}` }
  }
}

export const createHeadless = async ({
  skmtcRoot,
  projectName,
  name,
  token,
  origin,
  stackVersion,
  visibility = 'private',
  baseFiles
}: CreateArgs): Promise<CreateResult> => {
  const project = skmtcRoot.findProject(projectName)
  const contents = project.clientJson.contents
  if (!contents) {
    return fail(projectName, `no skmtc.config.json for "${projectName}"`, 'read')
  }

  // 1. Stack — from deno.json#name.
  const stackName = await readStackName(project.toPath())
  const stack = stackName ? parseScopedName(stackName) : undefined
  if (!stack) {
    return fail(
      projectName,
      `no stack — set a scoped \`name\` (@account/slug) in ${projectName}/deno.json and deploy it (skmtc deploy)`,
      'stack'
    )
  }

  const dest = resolveNewProject(name, stack.account)
  if (!dest) {
    return fail(
      projectName,
      `invalid project name "${name}" — expected a slug or @account/slug`,
      'read'
    )
  }

  const headers = { authorization: `Bearer ${token}` }

  // 2. API — use skmtc.config.json#api, else register the schema and remember it.
  let apiRegistered = false
  let api: Scoped | undefined
  let schemaStep: SchemaStep
  if (contents.api?.trim()) {
    api = parseScopedName(contents.api.trim()) ?? undefined
    if (!api) {
      return fail(projectName, `invalid skmtc.config.json#api "${contents.api}"`, 'api')
    }
    // Add the current local schema as a revision so the project binds it (no-op if unchanged).
    if (contents.source?.trim()) {
      const uploaded = await uploadSchemaRevision(contents.source.trim(), api, origin, token)
      if ('error' in uploaded) return fail(projectName, uploaded.error, 'api')
      schemaStep = uploaded.step
    } else {
      schemaStep = 'no-source'
    }
  } else {
    if (!contents.source?.trim()) {
      return fail(
        projectName,
        'no schema to bind — set `source` in skmtc.config.json (a file or URL)',
        'api'
      )
    }
    const registered = await registerSchema(contents.source.trim(), dest.account, origin, token)
    if ('error' in registered) {
      return fail(projectName, registered.error, 'api')
    }
    api = registered.api
    apiRegistered = true
    schemaStep = 'registered'
  }

  // 3. Project — create-only. A 409 means it exists; STOP (no overwrite).
  const stackPin = stackVersion?.trim()
    ? { mode: 'exact', version: stackVersion.trim() }
    : { mode: 'latest' }
  const createBody = {
    owner: dest.account,
    slug: dest.slug,
    visibility,
    description: `Generated from ${projectName} (stack ${stack.account}/${stack.slug})`,
    stack: `${stack.account}/${stack.slug}`,
    stackPin,
    api: `${api.account}/${api.slug}`,
    apiPin: { mode: 'latest' }
  }
  let projectUrl: string | undefined
  try {
    const res = await fetch(`${origin}/v1/projects`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(createBody)
    })
    if (res.status === 409) {
      return fail(
        projectName,
        `project ${dest.account}/${dest.slug} already exists — use \`skmtc push\` to update it, or pick another name`,
        'create'
      )
    }
    if (!res.ok) {
      const text = await res.text()
      const hint =
        res.status === 403
          ? ` — not authorized to create under ${dest.account}`
          : res.status === 422
            ? ` — check the stack ${stack.account}/${stack.slug} is deployed`
            : ''
      return fail(
        projectName,
        `create failed (${res.status})${hint}: ${text.slice(0, 300)}`,
        'create'
      )
    }
    const body: unknown = await res.json()
    if (isObject(body) && typeof body.htmlUrl === 'string') {
      projectUrl = body.htmlUrl
    }
  } catch (err) {
    return fail(projectName, errorMessage(err), 'create')
  }

  // 4. Seed config (+ base files).
  let enrichmentCount = 0
  try {
    const body = toClientConfigBody(contents)
    const res = await fetch(`${origin}/v1/projects/${toScopedPath(dest)}/client-config`, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (!res.ok) {
      const text = await res.text()
      return fail(
        projectName,
        `config seed failed (${res.status}) — project created: ${text.slice(0, 300)}`,
        'seed'
      )
    }
    const seeded: unknown = await res.json()
    enrichmentCount = isObject(seeded) ? arrayLen(seeded.enrichments) : 0
  } catch (err) {
    return fail(projectName, errorMessage(err), 'seed')
  }

  let baseFilesPushed: number | undefined
  if (baseFiles && Object.keys(baseFiles).length > 0) {
    try {
      const res = await fetch(`${origin}/v1/projects/${toScopedPath(dest)}/preview/base-files`, {
        method: 'PUT',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ files: baseFiles })
      })
      if (!res.ok) {
        const text = await res.text()
        return fail(
          projectName,
          `base-files seed failed (${res.status}): ${text.slice(0, 300)}`,
          'seed'
        )
      }
      await res.text()
      baseFilesPushed = Object.keys(baseFiles).length
    } catch (err) {
      return fail(projectName, errorMessage(err), 'seed')
    }
  }

  // 5. Record the remotes — but only FILL absent fields; never overwrite an
  //    existing `project`/`api` ref (that's the user's, and clobbering it would
  //    silently re-point push/pull). A fresh setup gets both recorded.
  let remoteWritten = false
  const nextProject = contents.project?.trim() ? contents.project : `@${dest.account}/${dest.slug}`
  const nextApi = contents.api?.trim() ? contents.api : `@${api.account}/${api.slug}`
  if (nextProject !== contents.project || nextApi !== contents.api) {
    try {
      project.clientJson.contents = {
        ...contents,
        project: nextProject,
        api: nextApi
      }
      await project.clientJson.write()
      remoteWritten = true
    } catch {
      // The project was created; the write-back is a convenience.
    }
  }

  return {
    type: 'created',
    projectName,
    project: dest,
    origin,
    stack: `${stack.account}/${stack.slug}`,
    api,
    apiRegistered,
    schemaStep,
    enrichmentCount,
    baseFilesPushed,
    remoteWritten,
    url: projectUrl
  }
}

type RmArgs = {
  skmtcRoot: SkmtcRoot
  projectName: string
  name: string
  token: string
  origin: string
}

export type RmResult =
  | {
      type: 'removed'
      projectName: string
      project: Scoped
      origin: string
      existed: boolean
    }
  | {
      type: 'failed'
      projectName: string
      reason: string
      stage: 'read' | 'delete'
    }

export const rmHeadless = async ({
  skmtcRoot,
  projectName,
  name,
  token,
  origin
}: RmArgs): Promise<RmResult> => {
  const project = skmtcRoot.findProject(projectName)
  const contents = project.clientJson.contents
  const stackName = await readStackName(project.toPath())
  const stack = stackName ? parseScopedName(stackName) : undefined
  const dest = resolveNewProject(
    name,
    stack?.account ?? (contents?.project ? (parseScopedName(contents.project)?.account ?? '') : '')
  )
  if (!dest || !dest.account) {
    return {
      type: 'failed',
      projectName,
      reason: `invalid project name "${name}" — expected @account/slug`,
      stage: 'read'
    }
  }
  try {
    const res = await fetch(`${origin}/v1/projects/${toScopedPath(dest)}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` }
    })
    if (res.status === 404) {
      return {
        type: 'removed',
        projectName,
        project: dest,
        origin,
        existed: false
      }
    }
    if (!res.ok) {
      const text = await res.text()
      const hint =
        res.status === 403
          ? ` — deleting needs the 'admin:resource' scope (your token lacks it)`
          : ''
      return {
        type: 'failed',
        projectName,
        reason: `delete failed (${res.status})${hint}: ${text.slice(0, 300)}`,
        stage: 'delete'
      }
    }
    await res.text()
    return {
      type: 'removed',
      projectName,
      project: dest,
      origin,
      existed: true
    }
  } catch (err) {
    return {
      type: 'failed',
      projectName,
      reason: errorMessage(err),
      stage: 'delete'
    }
  }
}
