/**
 * Headless `promote` path. Points a stack's `production` alias at the stack
 * server of one deployed version.
 *
 * Flow:
 *   1. Check the version: a semver, never an alias such as `production`.
 *   2. Read the stack identity from the project `deno.json#name`
 *      (`@account/slug`). Both checks come before any request.
 *   3. `GET /v1/stacks/{account}/{stack}/servers/{version}` reads the stack
 *      server (scope `read:catalog`). Only an `active` server goes on.
 *   4. `POST …/servers/{version}/promote`, no body, promotes it (scope
 *      `write:releases`) and answers with the stack server. Sent one time.
 *
 * The hub does not check the status, and it can change between steps 3 and
 * 4. So the status in the reply of step 4 decides between `promoted` and
 * `promoted-not-active`.
 */

import { tryParse } from '@std/semver/try-parse'
import {
  type DeployRoot,
  readHubMessage,
  readStackName,
  type StackDeploy,
  toStackDeploy
} from '@/lib/deploy-headless.ts'
import {
  errorMessage,
  isTimeoutError,
  rethrowTimeout,
  toSentence
} from '@/lib/api-publish-headless.ts'
import { toScopedPath } from '@/lib/scoped-name.ts'
import { DEFAULT_HUB_ENV, HUB_HOSTS, type HubEnv } from '@/lib/hub-env.ts'

/** The read and the promotion each get this long. */
export const PROMOTE_TIMEOUT_MS = 20_000

type PromoteHeadlessArgs = {
  skmtcRoot: DeployRoot
  projectName: string
  token: string
  /** The version to promote. There is no default. */
  version: string
  /** Hub base URL — defaults to https://api.skmtc.dev. */
  origin?: string
  /** The `--env` flag, for the commands the messages suggest. */
  envFlag?: HubEnv
  /** Aborted when the user cancels. No promotion is sent after that. */
  cancelSignal?: AbortSignal
  /** A seam for tests. */
  timeoutMs?: number
}

export type PromoteFailureStage = 'version' | 'identity' | 'server' | 'promote'

export type PromoteHeadlessResult =
  | {
      /**
       * `promoted-not-active`: the version is `production`, but the hub
       * answered that its stack server is not `active`.
       */
      type: 'promoted' | 'promoted-not-active'
      projectName: string
      stack: { account: string; slug: string }
      version: string
      /** The stack server, as the hub answered the promotion. */
      server: StackDeploy
    }
  | {
      type: 'failed'
      projectName: string
      stage: PromoteFailureStage
      reason: string
    }

/** 0 only when the promoted stack server is `active`. */
export const toPromoteExitCode = (result: PromoteHeadlessResult): number =>
  result.type === 'promoted' ? 0 : 1

/** What a suggested command must keep: the project, and `--env` when this run had it. */
type PromoteInvocation = { projectName: string; envFlag?: HubEnv }

const toEnvOption = (envFlag?: HubEnv): string => (envFlag ? ` --env ${envFlag}` : '')

const toPromoteCommand = (
  version: string,
  { projectName, envFlag }: PromoteInvocation
): string => `skmtc promote ${projectName} --version ${version}${toEnvOption(envFlag)}`

/** The lines that report a promotion, shared by the text output and the Ink view. */
export const toPromotedLines = (
  result: Exclude<PromoteHeadlessResult, { type: 'failed' }>,
  envFlag?: HubEnv
): string[] => {
  const { stack, version, server, projectName } = result
  const lead = `Promoted ${stack.account}/${stack.slug}@${version}: it is now \`production\``
  const wayBack = toPromoteCommand('<earlier version>', { projectName, envFlag })
  return [
    result.type === 'promoted' ? lead : `${lead}, but its stack server is not active`,
    `  status: ${server.status}`,
    ...(result.type === 'promoted'
      ? []
      : [`  reason: ${server.statusReason || '(the hub gave no reason)'}`]),
    ...(server.url ? [`  url: ${server.url}`] : []),
    ...(server.endpointUrl ? [`  endpoint: ${server.endpointUrl}`] : []),
    `To go back, promote the earlier version: \`${wayBack}\``
  ]
}

/** The plain text output of any result. */
export const toPromoteResultLines = (
  result: PromoteHeadlessResult,
  envFlag?: HubEnv
): string[] =>
  result.type === 'failed'
    ? [`Promote failed for "${result.projectName}" at ${result.stage}:`, `  ${result.reason}`]
    : toPromotedLines(result, envFlag)

/** One call to the stack server's routes: what both of them need. */
type ServerRequest = {
  /** `…/v1/stacks/{account}/{stack}/servers/{version}` */
  serverUrl: string
  token: string
  version: string
  invocation: PromoteInvocation
  cancelSignal?: AbortSignal
  timeoutMs: number
}

type ServerOutcome = { type: 'ok'; server: StackDeploy } | { type: 'failed'; reason: string }

const PROMOTED_NOTHING = 'This run promoted nothing.'

const CANCELED = 'the command was canceled.'

const toNoAnswer = (
  err: unknown,
  { serverUrl, timeoutMs, cancelSignal }: ServerRequest
): string => {
  if (cancelSignal?.aborted) return CANCELED
  return isTimeoutError(err)
    ? `the hub did not answer within ${timeoutMs / 1000} s.`
    : `cannot reach the hub at ${new URL(serverUrl).origin}: ${errorMessage(err)}.`
}

/** Ends the request, and the read of its reply, on the timeout or a cancel. */
const toSignal = ({ timeoutMs, cancelSignal }: ServerRequest): AbortSignal => {
  const timeout = AbortSignal.timeout(timeoutMs)
  return cancelSignal ? AbortSignal.any([timeout, cancelSignal]) : timeout
}

/** The stack server in a 2xx reply. A timeout or a cancel goes on to the caller's catch. */
const readServer = async (
  response: Response,
  { cancelSignal }: ServerRequest
): Promise<StackDeploy | null> =>
  toStackDeploy(
    await response.json().catch((error: unknown) => {
      if (cancelSignal?.aborted) throw error
      return rethrowTimeout(error)
    })
  )

/** The hub's reason. The status still counts when the body cannot be read. */
const readReason = (response: Response): Promise<string> =>
  readHubMessage(response).catch(() => "the hub's reason could not be read.")

/** Read the stack server. Anything but an `active` server is a failure. */
const readActiveServer = async (request: ServerRequest): Promise<ServerOutcome> => {
  const { serverUrl, token, version, invocation } = request
  const fail = (reason: string): ServerOutcome => ({
    type: 'failed',
    reason: `${reason} ${PROMOTED_NOTHING}`
  })
  try {
    const response = await fetch(serverUrl, {
      headers: { authorization: `Bearer ${token}` },
      signal: toSignal(request)
    })

    if (!response.ok) {
      const { status } = response
      const hubMessage = await readReason(response)
      if (status === 401 || status === 403) {
        return fail(
          `The hub refused to read the stack server of version ${version} (${status}): ` +
            `${hubMessage} The token needs the \`read:catalog\` scope to read the server ` +
            '(`write:catalog` includes it), and its account needs the `reader` role on the stack.'
        )
      }
      if (status === 404) {
        return fail(
          `Version ${version} has no stack server (${status}): ${hubMessage} If the ` +
            `version is stored, deploy it with \`skmtc deploy ${invocation.projectName} --version ${version} ` +
            `--existing${toEnvOption(invocation.envFlag)}\`.`
        )
      }
      return fail(
        `The stack server of version ${version} cannot be read (${status}): ${hubMessage}`
      )
    }

    const server = await readServer(response, request)
    if (server === null) {
      return fail(
        `The hub answered the read of the stack server of version ${version} with an ` +
          'unexpected payload.'
      )
    }
    if (server.status !== 'active') {
      return fail(
        `The stack server of version ${version} is \`${server.status}\`, not \`active\`. ` +
          `Reason: ${toSentence(server.statusReason || 'the hub gave no reason')}`
      )
    }
    return { type: 'ok', server }
  } catch (err) {
    return fail(
      `The stack server of version ${version} cannot be read: ${toNoAnswer(err, request)}`
    )
  }
}

/** The answers that the route gives when it refuses a promotion. */
const REFUSED_STATUSES = [401, 403, 404, 409]

/**
 * Promote the stack server. The request is sent one time. Only a refusal
 * says that nothing was promoted: after any other failure the hub may have
 * moved the alias.
 */
const promoteServer = async (request: ServerRequest): Promise<ServerOutcome> => {
  const { serverUrl, token, version, invocation } = request
  const toNotConfirmed = (cause: string): ServerOutcome => ({
    type: 'failed',
    reason:
      `promotion not confirmed: ${cause} The promotion of version ${version} may have ` +
      `happened. It is safe to run \`${toPromoteCommand(version, invocation)}\` again: it ` +
      'promotes the same version. But if somebody promoted another version in the meantime, ' +
      'the new run also undoes that promotion.'
  })
  try {
    const response = await fetch(`${serverUrl}/promote`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      // A followed redirect sends a second request.
      redirect: 'manual',
      signal: toSignal(request)
    })

    if (!response.ok) {
      const { status } = response
      const hubMessage = await readReason(response)
      if (!REFUSED_STATUSES.includes(status)) {
        return toNotConfirmed(`the hub answered ${status}: ${hubMessage}`)
      }
      const advice =
        status === 401 || status === 403
          ? ' The token needs the `write:releases` scope to promote, and its account needs ' +
            'the `writer` role on the stack.'
          : ''
      return {
        type: 'failed',
        reason:
          `The hub refused to promote version ${version} (${status}): ${hubMessage}${advice} ` +
          PROMOTED_NOTHING
      }
    }

    const server = await readServer(response, request)
    return server === null
      ? toNotConfirmed(`the hub answered ${response.status} with an unexpected payload.`)
      : { type: 'ok', server }
  } catch (err) {
    return toNotConfirmed(toNoAnswer(err, request))
  }
}

export const promoteHeadless = async ({
  skmtcRoot,
  projectName,
  token,
  version: versionFlag,
  origin = HUB_HOSTS[DEFAULT_HUB_ENV].api,
  envFlag,
  cancelSignal,
  timeoutMs = PROMOTE_TIMEOUT_MS
}: PromoteHeadlessArgs): Promise<PromoteHeadlessResult> => {
  const fail = (stage: PromoteFailureStage, reason: string): PromoteHeadlessResult => ({
    type: 'failed',
    projectName,
    stage,
    // `fetch` quotes a token that is not a valid header value in its error.
    reason: reason.replaceAll(token, '<token>')
  })

  // The hub's server routes also take the alias `production` as a version.
  // `tryParse` takes `v3.0.1`, which is not the stored version `3.0.1`.
  const version = versionFlag.trim()
  if (!/^\d/.test(version) || !tryParse(version)) {
    return fail(
      'version',
      `"${version}" is not a semver version. Pass the version to promote, such as ` +
        '`--version 3.0.1`.'
    )
  }

  const stack = await readStackName(skmtcRoot.findProject(projectName).toPath())
  if (stack === null) {
    return fail(
      'identity',
      'no stack to promote — set `name` to "@account/slug" in the project deno.json'
    )
  }

  const request: ServerRequest = {
    serverUrl: `${origin}/v1/stacks/${toScopedPath(stack)}/servers/${encodeURIComponent(version)}`,
    token,
    version,
    invocation: { projectName, envFlag },
    cancelSignal,
    timeoutMs
  }

  const read = await readActiveServer(request)
  if (read.type === 'failed') return fail('server', read.reason)
  // The cancel can come when the read is complete.
  if (cancelSignal?.aborted) return fail('server', `${CANCELED} ${PROMOTED_NOTHING}`)

  const promoted = await promoteServer(request)
  if (promoted.type === 'failed') return fail('promote', promoted.reason)

  return {
    type: promoted.server.status === 'active' ? 'promoted' : 'promoted-not-active',
    projectName,
    stack,
    version,
    server: promoted.server
  }
}
