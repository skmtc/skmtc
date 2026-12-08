import type { NewDatabase } from '@/types/NewDatabase.generated.ts'
import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  jsonBody,
  readNothing,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'
import { api } from '@/sdk/api.generated.ts'

export type CreateApiAccountsAccountIdD1DatabaseRequestArgs = { path: { account_id: string }; body: NewDatabase }

export const createApiAccountsAccountIdD1DatabaseRequest = (
  args: CreateApiAccountsAccountIdD1DatabaseRequestArgs,
): ApiRequest => ({
  method: 'POST',
  path: `/accounts/${segment('account_id', args.path.account_id)}/d1/database`,

  security: [[api.auth.bearerAuth]],
  body: jsonBody(args.body),
})

export const createApiAccountsAccountIdD1Database = async (
  client: ApiClient,
  args: CreateApiAccountsAccountIdD1DatabaseRequestArgs,
) => {
  const response = await sendRequest(buildRequest(client, createApiAccountsAccountIdD1DatabaseRequest(args)))

  await readNothing(response)
}
