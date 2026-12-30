import {
  failWithInvalidArg,
  failWithRecipe,
  resolveInputMode,
  resolveOutputFormat
} from '@/lib/strict-mode.ts'
import {
  apiImportHeadless,
  type ApiPublishFailed,
  apiPublishHeadless,
  sendApiUpload,
  type ApiPublishResult,
  type ApiPublishTarget,
  type ApiPublishTokenSource,
  type ApiVisibility,
  downloadPublishUrl,
  isPublishUrl,
  readPublishFile
} from '@/lib/api-publish-headless.ts'
import {
  exchangeLinkedRepositoryToken,
  readGithubOidcEnv,
  readIfAllowed,
  requestGithubOidcToken
} from '@/lib/github-oidc.ts'
import { resolveHubAuth, resolveHubTarget } from '@/lib/hub-token.ts'
import { HUB_HOSTS, type HubEnv, toMissingTokenHint } from '@/lib/hub-env.ts'
import { parseScopedName } from '@/lib/scoped-name.ts'
import { API_REF_PLACEHOLDER } from '@/lib/api-ref-arguments.ts'
import { type ApiLinkFailure, apiLinkHeadless } from '@/lib/api-link-headless.ts'
import {
  type ApiSourceFailure,
  apiSourceHeadless,
  apiSourceSetHeadless,
  apiVisibilitySetHeadless,
  type LiveSource
} from '@/lib/api-source-headless.ts'
import {
  type LinkTargetInvalid,
  resolveRepository,
  resolveWorkflow
} from '@/lib/linked-repo-detect.ts'
import { openUrl } from '@/lib/open-url.ts'
import { printHubFailure } from '@/lib/print-hub-failure.ts'
import { readEnv } from '@/lib/env.ts'

export const description =
  'Manage hub APIs: `publish` adds an OpenAPI document from a file, or makes a URL the source the hub follows; `link` makes a link request for a GitHub repository; `source` shows the URL the API follows.'

// --- publish ----------------------------------------------------------------

type RenderApiPublishArgs = {
  /** A file, or an `http:` or `https:` URL. */
  input: string | undefined
  api: string | undefined
  visibility: ApiVisibility | undefined
  originUrl: string | undefined
  /** `false` with `--no-refetch`. Unset: `true`. */
  refetch?: boolean
  token: string | undefined
  env: HubEnv | undefined
  jsonFlag?: boolean
  noInputFlag?: boolean
}

const PUBLISH_USAGE = `skmtc api ${API_REF_PLACEHOLDER} publish <file|url> [--no-refetch] [--public|--private] [--origin-url <url>] [--env <env>] [--token <pat>]`
const PUBLISH_EXAMPLE = 'skmtc api @acme/pets publish openapi.yaml'

/** What a missing or invalid API ref points to. */
const API_DISCOVER = 'The hub API as @account/slug, e.g. @acme/pets.'

export const renderApiPublish = async ({
  input,
  api,
  visibility,
  originUrl,
  refetch = true,
  token,
  env,
  jsonFlag,
  noInputFlag
}: RenderApiPublishArgs) => {
  resolveInputMode({ noInputFlag, jsonFlag })

  if (input === undefined) {
    return failWithRecipe({
      command: 'api publish',
      arg: '<file|url>',
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE,
      discover:
        'The OpenAPI document to publish: a file relative to the current directory, or an http(s) URL the hub follows.'
    })
  }

  if (!isPublishUrl(input) && !refetch) {
    return failWithInvalidArg({
      message: `--no-refetch needs a URL: the hub never refetches an uploaded file ("${input}")`,
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE
    })
  }

  if (isPublishUrl(input) && originUrl !== undefined) {
    return failWithInvalidArg({
      message: '--origin-url is for a file: a URL is its own origin',
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE
    })
  }

  if (api === undefined) {
    return failWithRecipe({
      command: 'api publish',
      arg: API_REF_PLACEHOLDER,
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE,
      discover: API_DISCOVER
    })
  }

  const scoped = parseScopedName(api)
  if (!scoped) {
    return failWithInvalidArg({
      message: `invalid --api "${api}" — expected @account/slug`,
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE
    })
  }

  const result = await runApiPublish({
    input,
    api: scoped,
    visibility,
    originUrl,
    refetch,
    tokenFlag: token,
    envFlag: env
  })

  if (result.type === 'missing') {
    return failWithRecipe({
      command: 'api publish',
      arg: '--token',
      usage: PUBLISH_USAGE,
      example: PUBLISH_EXAMPLE,
      discover: result.discover
    })
  }

  printApiPublishResult(result, { format: resolveOutputFormat({ jsonFlag }) })
  // A followed URL whose first fetch failed still exits 0: the source is set.
  Deno.exit(result.type === 'failed' ? 1 : 0)
}

/** `publish <url>`: the hub follows the URL. */
export type ApiPublishFollowed = {
  type: 'set'
  api: Scoped
  source: LiveSource
} & ApiPublishTarget

/** A failure of the sources route, with the hub it targeted. */
export type ApiPublishFollowFailed = ApiSourceFailure & ApiPublishTarget

/**
 * What the command did to the API's visibility. `created`: it created the
 * API with `to`. `changed`: it sent the PATCH; `from` is `null` when the hub
 * did not say the visibility before.
 */
export type VisibilityNote =
  | { type: 'created'; to: ApiVisibility }
  | { type: 'changed'; from: ApiVisibility | null; to: ApiVisibility }

export type ApiPublishOutcome = (ApiPublishResult | ApiPublishFollowed | ApiPublishFollowFailed) & {
  visibility?: VisibilityNote
}

/**
 * Publish `input`. A URL becomes the source the hub follows, unless
 * `refetch` is `false`: then it is downloaded and uploaded as a file is,
 * with the URL as its origin and refetch off, so the hub records the URL
 * and does not fetch it again. `missing` when there is no token to send.
 *
 * `visibility` unset leaves an existing API as it is; a missing API is
 * created private. Set, it is the visibility of a new API, and an existing
 * API with another one is changed before anything is published.
 */
export const runApiPublish = async ({
  input,
  api,
  visibility,
  originUrl,
  refetch = true,
  tokenFlag,
  envFlag
}: {
  input: string
  api: Scoped
  visibility: ApiVisibility | undefined
  originUrl: string | undefined
  refetch?: boolean
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
}): Promise<ApiPublishOutcome | ApiPublishMissing> => {
  if (!isPublishUrl(input)) {
    return await runApiUpload({ input, api, visibility, originUrl, tokenFlag, envFlag })
  }
  if (refetch) return await runApiFollow({ url: input, api, visibility, tokenFlag, envFlag })
  return await runApiUpload({
    input,
    api,
    visibility,
    originUrl: input,
    originRefetch: false,
    tokenFlag,
    envFlag
  })
}

/**
 * Read the file or download the URL, resolve the token, then upload. The
 * document comes first: an unreadable one spends no single-use OIDC token
 * and refreshes no stored login.
 */
const runApiUpload = async ({
  input,
  api,
  visibility,
  originUrl,
  originRefetch,
  tokenFlag,
  envFlag
}: {
  input: string
  api: Scoped
  visibility: ApiVisibility | undefined
  originUrl: string | undefined
  /** `false`: the hub records `originUrl` with refetch off. */
  originRefetch?: false
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
}): Promise<ApiPublishOutcome | ApiPublishMissing> => {
  const read = isPublishUrl(input) ? await downloadPublishUrl(input) : await readPublishFile(input)
  if (read.type === 'failed') {
    // Before any sign-in: name the hub the publish would target. No refresh, no request.
    const { origin, env } = resolveHubTarget({ tokenFlag, envFlag })
    return { ...read, origin, env }
  }

  const auth = await resolveApiPublishAuth({ tokenFlag, envFlag, api, originUrl })
  if (auth.type !== 'token') return auth
  const target = { origin: auth.origin, env: auth.env }

  const file = { bytes: read.bytes, filename: read.filename }
  const caller = { api, token: auth.token, tokenSource: auth.tokenSource, ...target }
  // The file goes to the hub once, through an upload URL. A linked repository
  // token cannot use one: the hub keeps it off the upload routes, so its
  // publish sends the bytes itself.
  const sent = auth.tokenSource === 'oidc' ? undefined : await sendApiUpload({ ...file, ...caller })
  if (sent?.type === 'failed') return sent

  const publish = (createWith: ApiVisibility | undefined) =>
    apiPublishHeadless({
      bytes: read.bytes,
      filename: read.filename,
      api,
      uploadId: sent?.uploadId,
      visibility: createWith,
      originUrl,
      originRefetch,
      token: auth.token,
      tokenSource: auth.tokenSource,
      ...target
    })

  // A linked repository token may only send the two upload routes: it can
  // neither read nor change visibility, and never retries a 404 as a create.
  // With a flag the create route publishes when the visibility matches, and
  // answers 409 when it differs.
  if (auth.tokenSource === 'oidc') return await publish(visibility)

  const step = await toVisibilityStep({ api, visibility, token: auth.token, ...target })
  if (step.type === 'failed') return { ...step, ...target }
  if (step.type === 'missing') return await create(publish, visibility)

  const published = await publish(undefined)
  // A 404 after a read that found the API is reported as it is, with any change made.
  if (isNotFound(published) && step.type === 'skipped') return await create(publish, visibility)
  return withNote(published, step.type === 'exists' ? step.change : undefined)
}

/** Create the API through `send`, private unless `visibility` says otherwise. */
const create = async <Result extends ApiPublishResult>(
  send: (visibility: ApiVisibility) => Promise<Result>,
  visibility: ApiVisibility | undefined
): Promise<ApiPublishOutcome> => {
  const to = visibility ?? 'private'
  const result = await send(to)
  return result.type === 'published' && result.created
    ? { ...result, visibility: { type: 'created', to } }
    : result
}

const withNote = <Result extends ApiPublishOutcome>(
  result: Result,
  note: VisibilityNote | undefined
): ApiPublishOutcome => (note ? { ...result, visibility: note } : result)

type VisibilityStep =
  /** No visibility asked for: nothing was read. */
  | { type: 'skipped' }
  | { type: 'missing' }
  /** `change`: the PATCH this step sent. */
  | { type: 'exists'; change: VisibilityNote | undefined }
  | ApiSourceFailure

/**
 * With `visibility` set, read the API, and change its visibility when it
 * differs, before anything is published. A PATCH that fails stops here.
 */
const toVisibilityStep = async ({
  api,
  visibility,
  token,
  origin,
  env
}: {
  api: Scoped
  visibility: ApiVisibility | undefined
  token: string
} & ApiPublishTarget): Promise<VisibilityStep> => {
  if (visibility === undefined) return { type: 'skipped' }

  const read = await apiSourceHeadless({ api, token, origin, env })
  if (read.type === 'failed') return read.code === 'not-found' ? { type: 'missing' } : read
  if (read.visibility === visibility) return { type: 'exists', change: undefined }

  const updated = await apiVisibilitySetHeadless({ api, visibility, token, origin, env })
  if (updated.type === 'failed') {
    return {
      ...updated,
      message: `@${api.account}/${api.slug} was not made ${visibility}, and nothing was published. ${updated.message}`
    }
  }
  return { type: 'exists', change: { type: 'changed', from: read.visibility, to: visibility } }
}

/**
 * Resolve the token, then make `url` the live source of `api`. A missing API
 * is created from the URL, private unless `visibility` says otherwise.
 */
const runApiFollow = async ({
  url,
  api,
  visibility,
  tokenFlag,
  envFlag
}: {
  url: string
  api: Scoped
  visibility: ApiVisibility | undefined
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
}): Promise<ApiPublishOutcome | ApiPublishMissing> => {
  // A linked repository token can neither add a source nor import: no OIDC exchange.
  const auth = await resolveHubAuth({ tokenFlag, envFlag })
  if (!auth.token) {
    const missingTokenHint = toMissingTokenHint(auth.env)
    return {
      type: 'missing',
      discover:
        readGithubOidcEnv() === undefined
          ? missingTokenHint
          : 'A URL that the hub follows needs `skmtc login` or a PAT: a linked repository token cannot set a live source. ' +
            missingTokenHint
    }
  }
  const target = { origin: auth.origin, env: auth.env }
  const token = auth.token
  const importFrom = (to: ApiVisibility) =>
    apiImportHeadless({ url, api, visibility: to, token, ...target })

  const step = await toVisibilityStep({ api, visibility, token, ...target })
  if (step.type === 'failed') return { ...step, ...target }
  if (step.type === 'missing') return await create(importFrom, visibility)
  const change = step.type === 'exists' ? step.change : undefined

  const set = await apiSourceSetHeadless({ api, url, token, ...target })
  if (set.type === 'set') return withNote({ type: 'set', api, source: set.source, ...target }, change)
  if (isNotFound(set) && step.type === 'skipped') return await create(importFrom, visibility)
  return withNote({ ...set, ...target }, change)
}

const isNotFound = (result: { type: string; code?: string }): boolean =>
  result.type === 'failed' && result.code === 'not-found'

type ApiPublishAuth =
  | {
      type: 'token'
      token: string
      tokenSource: ApiPublishTokenSource
      origin: string
      env: HubEnv
    }
  | ApiPublishMissing
  | ApiPublishFailed

/** No token and no way to get one: the caller prints the recipe, exit 2. */
export type ApiPublishMissing = { type: 'missing'; discover: string }

/**
 * The token `api publish` sends: `--token`, `$SKMTC_HUB_TOKEN` or the
 * `skmtc login` store, through `resolveHubAuth`. Only when none of them
 * gives a token, and the command runs in GitHub Actions, the job's OIDC
 * token is exchanged for a linked repository token.
 */
const resolveApiPublishAuth = async ({
  tokenFlag,
  envFlag,
  api,
  originUrl
}: {
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
  api: { account: string; slug: string }
  originUrl: string | undefined
}): Promise<ApiPublishAuth> => {
  const resolved = await resolveHubAuth({ tokenFlag, envFlag })
  if (resolved.token) {
    return {
      type: 'token',
      token: resolved.token,
      tokenSource: 'explicit',
      origin: resolved.origin,
      env: resolved.env
    }
  }

  const githubOidc = readGithubOidcEnv()
  if (githubOidc === undefined) {
    return { type: 'missing', discover: toMissingTokenHint(resolved.env) }
  }
  if (githubOidc === 'missing-permission') {
    const missingTokenHint = toMissingTokenHint(resolved.env)
    return {
      type: 'missing',
      discover:
        'Running in GitHub Actions without an OIDC token. Add `permissions: id-token: write` ' +
        'to the job (a pull request from a fork never gets one), or ' +
        `${missingTokenHint[0].toLowerCase()}${missingTokenHint.slice(1)}`
    }
  }

  // The hub refuses a source from a linked repository token on both routes.
  // Refuse it here, before the single-use OIDC token is spent.
  const target = { origin: resolved.origin, env: resolved.env }
  if (originUrl !== undefined) {
    return {
      type: 'failed',
      code: 'bad-request',
      message:
        '--origin-url, or a URL with --no-refetch, needs `skmtc login` or a PAT: a linked repository token cannot add a source.',
      ...target
    }
  }

  const githubToken = await requestGithubOidcToken({ ...githubOidc, audience: resolved.origin })
  if (githubToken.type === 'failed') return { ...githubToken, ...target }

  const linked = await exchangeLinkedRepositoryToken({
    origin: resolved.origin,
    api,
    githubToken: githubToken.token
  })
  if (linked.type === 'failed') return { ...linked, ...target }

  return {
    type: 'token',
    token: linked.token,
    tokenSource: 'oidc',
    origin: resolved.origin,
    env: resolved.env
  }
}

export const printApiPublishResult = (
  result: ApiPublishOutcome,
  { format }: { format: 'text' | 'json' }
): void => {
  if (format === 'json') {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  switch (result.type) {
    case 'published': {
      const name = `@${result.api.account}/${result.api.slug}`
      console.log(
        result.deduped
          ? `Published ${name} revision ${result.revision}, unchanged (deduped)`
          : `Published ${name} revision ${result.revision}`
      )
      if (result.visibility) console.log(`  ${toVisibilityText(result.api, result.visibility)}`)
      else if (result.created) console.log('  created API')
      console.log(`  ${result.url}`)
      console.log(`  hub: ${toTargetText(result)}`)
      return
    }
    case 'set': {
      console.log(`@${result.api.account}/${result.api.slug} now follows ${result.source.url}`)
      if (result.visibility) console.log(`  ${toVisibilityText(result.api, result.visibility)}`)
      printFetchResult('first fetch', result.source)
      console.log(`  hub: ${toTargetText(result)}`)
      return
    }
    case 'failed': {
      printHubFailure('Publish failed', result)
      // The PATCH went in before the publish failed: say so.
      if (result.visibility) console.error(`  ${toVisibilityText(null, result.visibility)}`)
      console.error(`  hub: ${toTargetText(result)}`)
      return
    }
    default: {
      const _exhaustive: never = result
      throw new Error(`Unhandled api publish result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/**
 * `created API @acme/pets (private)`, or `made private (was public)`. A
 * created API is named, so that a typo in the ref shows.
 */
const toVisibilityText = (api: Scoped | null, note: VisibilityNote): string =>
  note.type === 'created'
    ? `created API${api ? ` @${api.account}/${api.slug}` : ''} (${note.to})`
    : `made ${note.to} (was ${note.from ?? 'not given by the hub'})`

/** The hub a publish targeted, e.g. `https://api.skmtc.dev (production)`. */
const toTargetText = ({ origin, env }: ApiPublishTarget): string => `${origin} (${env})`

// --- link -------------------------------------------------------------------

type RenderApiLinkArgs = {
  api: string | undefined
  repo: string | undefined
  workflow: string | undefined
  environment: string | undefined
  /** `false` with `--no-open`. */
  open: boolean
  token: string | undefined
  env: HubEnv | undefined
  jsonFlag?: boolean
  noInputFlag?: boolean
}

const LINK_USAGE = `skmtc api ${API_REF_PLACEHOLDER} link [--repo <owner>/<repo>] [--workflow <path>] [--environment <name>] [--no-open] [--env <env>] [--token <pat>]`
const LINK_EXAMPLE = 'skmtc api @acme/pets link'

export const renderApiLink = async ({
  api,
  repo,
  workflow,
  environment,
  open,
  token,
  env,
  jsonFlag,
  noInputFlag
}: RenderApiLinkArgs) => {
  resolveInputMode({ noInputFlag, jsonFlag })

  if (api === undefined) {
    return failWithRecipe({
      command: 'api link',
      arg: API_REF_PLACEHOLDER,
      usage: LINK_USAGE,
      example: LINK_EXAMPLE,
      discover: API_DISCOVER
    })
  }

  const scoped = parseScopedName(api)
  if (!scoped) {
    return failWithInvalidArg({
      message: `invalid --api "${api}" — expected @account/slug`,
      usage: LINK_USAGE,
      example: LINK_EXAMPLE
    })
  }

  const result = await runApiLink({
    api: scoped,
    repoFlag: repo,
    workflowFlag: workflow,
    environment,
    openFlag: open,
    tokenFlag: token,
    envFlag: env
  })

  if (result.type === 'invalid') {
    return failWithInvalidArg({ message: result.message, usage: LINK_USAGE, example: LINK_EXAMPLE })
  }

  if (result.type === 'missing') {
    return failWithRecipe({
      command: 'api link',
      arg: '--token',
      usage: LINK_USAGE,
      example: LINK_EXAMPLE,
      discover: result.discover
    })
  }

  printApiLinkResult(result, { format: resolveOutputFormat({ jsonFlag }) })
  Deno.exit(result.type === 'failed' ? 1 : 0)
}

export type ApiLinkResult =
  | {
      type: 'requested'
      api: { account: string; slug: string }
      repository: string
      workflow: string
      /** `null`: any environment. */
      environment: string | null
      id: string
      url: string
      expiresAt: string
      origin: string
      /** The browser was opened on `url`. */
      opened: boolean
    }
  | ApiLinkFailure

/**
 * Read the repository and the workflow, resolve the token, then make the
 * link request and open the browser. Git and the workflows come first: a
 * bad input refreshes no stored login.
 */
export const runApiLink = async ({
  api,
  repoFlag,
  workflowFlag,
  environment,
  openFlag,
  tokenFlag,
  envFlag,
  cwd = Deno.cwd(),
  open = openUrl
}: {
  api: { account: string; slug: string }
  repoFlag: string | undefined
  workflowFlag: string | undefined
  environment: string | undefined
  openFlag: boolean
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
  cwd?: string
  open?: (url: string) => Promise<boolean>
}): Promise<ApiLinkResult | LinkTargetInvalid | ApiPublishMissing> => {
  const repository = await resolveRepository({ repoFlag, cwd })
  if (repository.type === 'invalid') return repository

  const workflow = await resolveWorkflow({ workflowFlag, cwd })
  if (workflow.type === 'invalid') return workflow

  // A linked repository token gets 403 on this route: no OIDC exchange.
  const auth = await resolveHubAuth({ tokenFlag, envFlag })
  if (!auth.token) return { type: 'missing', discover: toMissingTokenHint(auth.env) }

  // Read before the request: an environment read that fails must not end
  // the command after the hub made a request.
  const mayOpen = openFlag && !isCi()

  const requested = await apiLinkHeadless({
    api,
    repository: repository.repository,
    workflow: workflow.workflow,
    environment,
    token: auth.token,
    origin: auth.origin,
    env: auth.env
  })
  if (requested.type === 'failed') return requested

  const shouldOpen = mayOpen && isSiteUrl(requested.url, auth.env)

  return {
    type: 'requested',
    api,
    repository: repository.repository,
    workflow: workflow.workflow,
    environment: environment ?? null,
    id: requested.id,
    url: requested.url,
    expiresAt: requested.expiresAt,
    origin: auth.origin,
    opened: shouldOpen ? await open(requested.url) : false
  }
}

const isCi = (): boolean =>
  readIfAllowed(() => readEnv('GITHUB_ACTIONS')) === 'true' ||
  readIfAllowed(() => readEnv('CI')) === 'true'

/** Only a page on the environment's own site is opened. */
const isSiteUrl = (url: string, env: HubEnv): boolean => {
  try {
    return new URL(url).origin === HUB_HOSTS[env].web
  } catch {
    return false
  }
}

export const printApiLinkResult = (
  result: ApiLinkResult,
  { format }: { format: 'text' | 'json' }
): void => {
  if (format === 'json') {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  switch (result.type) {
    case 'requested': {
      console.log(`Link request made for @${result.api.account}/${result.api.slug}`)
      console.log(`  repository:  ${result.repository}`)
      console.log(`  workflow:    ${result.workflow}`)
      console.log(`  environment: ${result.environment ?? 'any'}`)
      console.log(
        result.opened
          ? 'Check these values on the page opened in your browser, then select Link repository:'
          : 'Open this page, check these values, then select Link repository:'
      )
      console.log(`  ${result.url}`)
      console.log(`  expires ${result.expiresAt}`)
      return
    }
    case 'failed': {
      printHubFailure('Link request failed', result)
      return
    }
    default: {
      const _exhaustive: never = result
      throw new Error(`Unhandled api link result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

// --- source -----------------------------------------------------------------

type Scoped = { account: string; slug: string }

const SOURCE_USAGE = `skmtc api ${API_REF_PLACEHOLDER} source [--env <env>] [--token <pat>]`
const SOURCE_EXAMPLE = 'skmtc api @acme/pets source'

/** The command that sets the live source of `api`. */
export const toSourceSetCommand = (api: Scoped): string =>
  `skmtc api @${api.account}/${api.slug} publish <url>`

type RenderApiSourceArgs = {
  api: string | undefined
  token: string | undefined
  env: HubEnv | undefined
  jsonFlag?: boolean
  noInputFlag?: boolean
}

export const renderApiSource = async ({
  api,
  token,
  env,
  jsonFlag,
  noInputFlag
}: RenderApiSourceArgs) => {
  resolveInputMode({ noInputFlag, jsonFlag })

  if (api === undefined) {
    return failWithRecipe({
      command: 'api source',
      arg: API_REF_PLACEHOLDER,
      usage: SOURCE_USAGE,
      example: SOURCE_EXAMPLE,
      discover: API_DISCOVER
    })
  }

  const scoped = parseScopedName(api)
  if (!scoped) {
    return failWithInvalidArg({
      message: `invalid --api "${api}" — expected @account/slug`,
      usage: SOURCE_USAGE,
      example: SOURCE_EXAMPLE
    })
  }

  const result = await runApiSource({ api: scoped, tokenFlag: token, envFlag: env })

  printApiSourceResult(result, { format: resolveOutputFormat({ jsonFlag }) })
  Deno.exit(result.type === 'failed' ? 1 : 0)
}

export type ApiSourceResult =
  | {
      type: 'source'
      api: Scoped
      /** `null`: the API has no live source. */
      source: LiveSource | null
      origin: string
    }
  | ApiSourceFailure

/** Read the live source. A token is sent when there is one; without one the hub answers 401, on a public API too. */
export const runApiSource = async ({
  api,
  tokenFlag,
  envFlag
}: {
  api: Scoped
  tokenFlag: string | undefined
  envFlag: HubEnv | undefined
}): Promise<ApiSourceResult> => {
  const auth = await resolveHubAuth({ tokenFlag, envFlag })

  const read = await apiSourceHeadless({
    api,
    token: auth.token,
    origin: auth.origin,
    env: auth.env
  })
  if (read.type === 'failed') return read

  return { type: 'source', api, source: read.source, origin: auth.origin }
}

export const printApiSourceResult = (
  result: ApiSourceResult,
  { format }: { format: 'text' | 'json' }
): void => {
  if (format === 'json') {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  switch (result.type) {
    case 'source': {
      const name = `@${result.api.account}/${result.api.slug}`
      if (result.source === null) {
        console.log(`${name} has no live source. Set one with:`)
        console.log(`  ${toSourceSetCommand(result.api)}`)
        return
      }
      console.log(`${name} follows ${result.source.url}`)
      printFetchResult('last checked', result.source)
      return
    }
    case 'failed': {
      printHubFailure('Source read failed', result)
      return
    }
    default: {
      const _exhaustive: never = result
      throw new Error(`Unhandled api source result: ${JSON.stringify(_exhaustive)}`)
    }
  }
}

/** The time and the result of the last fetch, and its error when it failed. */
const printFetchResult = (label: string, source: LiveSource): void => {
  console.log(
    `  ${label}: ${source.lastCheckedAt ?? 'never'} (${source.lastStatus ?? 'no result'})`
  )
  if (source.lastError !== null) console.log(`  error: ${source.lastError}`)
}
