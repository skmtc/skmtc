// Written by hand: what the SDK generator is to write for POST /accounts/{account_id}/d1/database.
// An object body. The response has no schema, so the function returns nothing.
import { api } from '@/sdk/api.generated.ts'
import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  jsonBody,
  readNothing,
  secretProperties,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'
import type { NewDatabase } from '@/types/NewDatabase.generated.ts'

export type CreateApiAccountsAccountIdD1DatabaseArgs = {
  account_id: string
  body: NewDatabase
}

/** The request, not sent. */
export const createApiAccountsAccountIdD1DatabaseRequest = (
  { account_id, body }: CreateApiAccountsAccountIdD1DatabaseArgs,
): ApiRequest => ({
  method: 'POST',
  path: `/accounts/${segment('account_id', account_id)}/d1/database`,
  security: [[api.auth.bearerAuth]],
  body: secretProperties(jsonBody(body), ['token']),
})

/** Sends the request. */
export const createApiAccountsAccountIdD1Database = async (
  client: ApiClient,
  args: CreateApiAccountsAccountIdD1DatabaseArgs,
): Promise<void> => {
  const response = await sendRequest(buildRequest(client, createApiAccountsAccountIdD1DatabaseRequest(args)))

  await readNothing(response)
}
