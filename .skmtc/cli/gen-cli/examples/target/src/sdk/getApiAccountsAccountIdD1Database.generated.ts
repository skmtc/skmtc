import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  exploded,
  readNothing,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'
import { api } from '@/sdk/api.generated.ts'

export type GetApiAccountsAccountIdD1DatabaseRequestArgs = {
  path: { account_id: string }
  query: { name?: string | undefined; page?: number | undefined; order?: ('asc' | 'desc') | undefined }
}

export const getApiAccountsAccountIdD1DatabaseRequest = (
  args: GetApiAccountsAccountIdD1DatabaseRequestArgs,
): ApiRequest => ({
  method: 'GET',
  path: `/accounts/${segment('account_id', args.path.account_id)}/d1/database`,
  query: [exploded('name', args.query.name), exploded('page', args.query.page), exploded('order', args.query.order)],

  security: [[api.auth.bearerAuth]],
})

export const getApiAccountsAccountIdD1Database = async (
  client: ApiClient,
  args: GetApiAccountsAccountIdD1DatabaseRequestArgs,
) => {
  const response = await sendRequest(buildRequest(client, getApiAccountsAccountIdD1DatabaseRequest(args)))

  await readNothing(response)
}
