import type { ClientSettings } from '@skmtc/core/Settings'
import type { FormatWarning } from '@skmtc/format/types'
import type { ManifestContent } from '@skmtc/core/Manifest'
import type { GenerationMapEntry } from '@skmtc/core/Anchors/generationMap'
import type { Sidecar } from '@skmtc/core/Anchors/sidecar'
import { logLine, type LogLine } from '@skmtc/core/LogLine'
import * as v from 'valibot'
import { type FileType, fileTypeToProtocol } from '@/lib/types.ts'
import type { GenerateResponse } from '@/types/generateResponse.ts'
import { resolveHubAuth } from '@/lib/hub-token.ts'
import { toHubEnvFromServerUrl } from '@/lib/hub-env.ts'

type GenerateWithServerArgs = {
  /**
   * Base URL of a DEPLOYED stack server, e.g.
   * `https://api.skmtc.net/v1/stacks/acme/react-stack/servers/3.0.1`. The
   * generate request is POSTed to `{stackUrl}/artifacts`.
   */
  stackUrl: string
  schemaContents: string
  fileType: FileType
  clientSettings: ClientSettings | undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The server's `logs`, or `undefined` when a server on an older core sends none. */
const toLogLines = (value: unknown): LogLine[] | undefined => {
  const parsed = v.safeParse(v.array(logLine), value)

  return parsed.success ? parsed.output : undefined
}

/**
 * Generate against a DEPLOYED stack server instead of loading the local
 * `bundle.js`. POSTs the raw schema + settings to `{stackUrl}/artifacts` — the
 * `@skmtc/server` contract, which runs the Swagger 2 → 3.0 conversion
 * itself — and returns the same {@link GenerateResponse} shape the local worker
 * produces, so `writeGeneratedFiles` (stale cleanup + byte-identical dedup +
 * manifest write) needs no changes.
 *
 * Attaches the hub token (`$SKMTC_HUB_TOKEN` → `~/.skmtc/auth.json`) for
 * private stacks, but only when `stackUrl` is the API of the token's
 * environment or one account subdomain of its stack server domain: a token
 * is never sent to another host. When the stored sign-in cannot be
 * refreshed, it warns and generates anonymously, so a public stack still
 * works.
 */
export const generateWithServer = async ({
  stackUrl,
  schemaContents,
  fileType,
  clientSettings
}: GenerateWithServerArgs): Promise<GenerateResponse> => {
  // Append `/artifacts` to the PATH while preserving any query string on
  // `serverUrl` (e.g. `?preview=true`, set by the hub's preview seed to mark the
  // run ephemeral) — a plain string concat would corrupt `…/servers/1.0?preview=true`.
  const endpointUrl = new URL(stackUrl)
  endpointUrl.pathname = `${endpointUrl.pathname.replace(/\/+$/, '')}/artifacts`
  const endpoint = endpointUrl.toString()
  const protocol = fileTypeToProtocol(fileType)

  const headers: Record<string, string> = { 'content-type': 'application/json' }
  // A host that is no hub host never gets a token, so do not resolve (or
  // refresh) one for it.
  const serverEnv = toHubEnvFromServerUrl(endpointUrl)
  const auth = !serverEnv
    ? undefined
    : await resolveHubAuth().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`Generating without a hub token: ${message}`)
        return undefined
      })
  if (auth?.token && auth.env === serverEnv) {
    headers.authorization = `Bearer ${auth.token}`
  }

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      // `generateLocal` reads the sidecars and the generation map, and writes
      // them when anchors are on. `@skmtc/server` from 0.6.0 makes them only
      // when the request asks. 0.5.x honors the field, and a server before
      // 0.5.0 ignores it and makes them anyway. The request asks for them
      // also when anchors are off: a run with attribution gives the renders
      // that `clean` compares with, and it does not fail for a
      // stack that inserts a projection its entry does not list.
      body: JSON.stringify({
        protocol,
        schema: schemaContents,
        clientSettings,
        attribution: true
      })
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to reach stack server at ${endpoint}: ${message}`)
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(
      `Stack server ${endpoint} responded ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ''}`
    )
  }

  const body: unknown = await response.json()
  if (!isRecord(body) || !isRecord(body.artifacts) || !isRecord(body.manifest)) {
    throw new Error(`Stack server ${endpoint} returned an unexpected response shape`)
  }

  // The JSON boundary is untyped; the server is the `@skmtc/server` contract,
  // which returns exactly a `GenerateResponse`. Narrowed above; cast the leaves.
  return {
    artifacts: body.artifacts as Record<string, string>,
    manifest: body.manifest as ManifestContent,
    logs: toLogLines(body.logs),
    sidecars: body.sidecars as Record<string, Sidecar> | undefined,
    generationMap: body.generationMap as GenerationMapEntry[] | undefined,
    formatWarnings: toFormatWarnings(body.formatWarnings)
  }
}

const formatWarnings = v.array(v.object({ path: v.optional(v.string()), message: v.string() }))

/** `undefined` from a server that did not format. */
const toFormatWarnings = (value: unknown): FormatWarning[] | undefined => {
  const parsed = v.safeParse(formatWarnings, value)
  return parsed.success ? parsed.output : undefined
}
