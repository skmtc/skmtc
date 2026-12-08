// Written by hand: what the SDK generator is to write for POST /accounts/{account_id}/pools/preview.
// An optional union body: a pool with a name and an optional location, or a batch.
import { api } from '@/sdk/api.generated.ts'
import {
  type ApiClient,
  type ApiRequest,
  buildRequest,
  jsonBody,
  readNothing,
  segment,
  sendRequest,
} from '@/sdk/lib/request.ts'

export type CreateApiAccountsAccountIdPoolsPreviewArgs = {
  account_id: string
  body?:
    | { name: string; location?: { lat?: number | undefined; long?: number | undefined } | undefined }
    | { batch: string }
    | undefined
}

/** The request, not sent. */
export const createApiAccountsAccountIdPoolsPreviewRequest = (
  { account_id, body }: CreateApiAccountsAccountIdPoolsPreviewArgs,
): ApiRequest => ({
  method: 'POST',
  path: `/accounts/${segment('account_id', account_id)}/pools/preview`,
  security: [[api.auth.bearerAuth]],
  body: jsonBody(body),
})

/** Sends the request. */
export const createApiAccountsAccountIdPoolsPreview = async (
  client: ApiClient,
  args: CreateApiAccountsAccountIdPoolsPreviewArgs,
): Promise<void> => {
  const response = await sendRequest(buildRequest(client, createApiAccountsAccountIdPoolsPreviewRequest(args)))

  await readNothing(response)
}
