import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  exploded,
  header,
  readNothing,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'
import { api } from '@/sdk/api.generated.ts'

export type GetApiAccountsAccountIdD1DatabaseRequestArgs = {
  account_id: string
  name?: string | undefined
  page?: number | undefined
  order?: ('asc' | 'desc') | undefined
  Authorization?: string | undefined
}

export const getApiAccountsAccountIdD1DatabaseRequest = (
  args: GetApiAccountsAccountIdD1DatabaseRequestArgs,
): ApiRequest => ({
  method: 'GET',
  path: `/accounts/${segment('account_id', args.account_id)}/d1/database`,
  query: [exploded('name', args.name), exploded('page', args.page), exploded('order', args.order)],
  headers: [header('Authorization', args.Authorization)],
  security: [[api.auth.bearerAuth]],
})

export const getApiAccountsAccountIdD1Database = async (
  client: ApiClient,
  args: GetApiAccountsAccountIdD1DatabaseRequestArgs,
) => {
  const response = await sendRequest(buildRequest(client, getApiAccountsAccountIdD1DatabaseRequest(args)))

  await readNothing(response)
}
