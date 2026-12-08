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

export type CreateApiAccountsAccountIdPoolsPreviewRequestArgs = {
  path: { account_id: string }
  body?:
    | ({ name: string; location?: ({ lat?: number | undefined; long?: number | undefined }) | undefined } | {
      batch: string
    })
    | undefined
}

export const createApiAccountsAccountIdPoolsPreviewRequest = (
  args: CreateApiAccountsAccountIdPoolsPreviewRequestArgs,
): ApiRequest => ({
  method: 'POST',
  path: `/accounts/${segment('account_id', args.path.account_id)}/pools/preview`,

  security: [[api.auth.bearerAuth]],
  body: jsonBody(args.body),
})

export const createApiAccountsAccountIdPoolsPreview = async (
  client: ApiClient,
  args: CreateApiAccountsAccountIdPoolsPreviewRequestArgs,
) => {
  const response = await sendRequest(buildRequest(client, createApiAccountsAccountIdPoolsPreviewRequest(args)))

  await readNothing(response)
}
