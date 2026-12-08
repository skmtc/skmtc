// Written by hand: what the SDK generator is to write for GET /accounts/{account_id}/d1/database.
// The fixture's response has no schema. The one here is made up, to show a response that is parsed.
import { z } from 'zod'
import { api } from '@/sdk/api.generated.ts'
import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  exploded,
  readJson,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'

export type GetApiAccountsAccountIdD1DatabaseArgs = {
  account_id: string
  name?: string | undefined
  page?: number | undefined
  order?: 'asc' | 'desc' | undefined
}

export const getApiAccountsAccountIdD1DatabaseResponse = z.object({
  result: z.array(z.object({ uuid: z.string(), name: z.string() })),
})

export type GetApiAccountsAccountIdD1DatabaseResponse = {
  result: { uuid: string; name: string }[]
}

/** The request, not sent. */
export const getApiAccountsAccountIdD1DatabaseRequest = (
  { account_id, name, page, order }: GetApiAccountsAccountIdD1DatabaseArgs,
): ApiRequest => ({
  method: 'GET',
  path: `/accounts/${segment('account_id', account_id)}/d1/database`,
  query: [exploded('name', name), exploded('page', page), exploded('order', order)],
  security: [[api.auth.bearerAuth]],
})

/** Sends the request, and returns the response the schema accepts. */
export const getApiAccountsAccountIdD1Database = async (
  client: ApiClient,
  args: GetApiAccountsAccountIdD1DatabaseArgs,
): Promise<GetApiAccountsAccountIdD1DatabaseResponse> => {
  const response = await sendRequest(buildRequest(client, getApiAccountsAccountIdD1DatabaseRequest(args)))

  return getApiAccountsAccountIdD1DatabaseResponse.parse(await readJson(response))
}
