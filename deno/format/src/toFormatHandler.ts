import * as v from 'valibot'
import type { Formatter } from '@/src/types.ts'
import { formatRequest } from '@/src/wire.ts'

/** A handler for `Deno.serve`, or for the `fetch` of a Worker. */
export type FormatHandler = (request: Request) => Promise<Response>

/**
 * The server side of `remoteFormatter`. It does no authentication: put it on a
 * private network or a service binding, or check the request before it.
 */
export const toFormatHandler = (formatter: Formatter): FormatHandler => async request => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'method_not_allowed' }, {
      status: 405,
      headers: { allow: 'POST' }
    })
  }

  const body: unknown = await request.json().catch(() => undefined)
  const parsed = v.safeParse(formatRequest, body)
  if (!parsed.success) {
    const form = '{ "files": { "<path>": "<text>" }, "config"?: settings.format }'
    const message = `Send JSON of the form ${form}. ${parsed.issues[0].message}`
    return Response.json({ error: 'invalid_request', message }, { status: 400 })
  }

  const result = await formatter(parsed.output)
  return Response.json(result)
}
