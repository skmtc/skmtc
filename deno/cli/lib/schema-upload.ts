/**
 * How the CLI sends an API schema file to skmtc-hub: through an upload URL.
 *
 *  1. `POST /v1/apis/publish/uploads` makes an upload: an ID and a URL.
 *  2. The file goes to the URL. The token in the URL is the credential.
 *  3. `POST /v1/apis/publish/from-upload` publishes the upload, by its ID.
 *
 * A refused publish keeps the upload, so a second publish of the same ID
 * sends no file again.
 *
 * A linked repository token (GitHub Actions) does not use this module. The
 * hub keeps that token off the upload routes, so that it cannot pass its
 * access to a URL.
 */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The file is at the hub under `uploadId`, or the hub refused a step with `response`. */
export type StoredSchemaUpload =
  | { type: 'stored'; uploadId: string }
  | { type: 'refused'; response: Response }

type StoreSchemaUploadArgs = {
  origin: string
  token: string
  bytes: Uint8Array<ArrayBuffer>
  filename: string
  signal?: AbortSignal
}

/** The ID and the URL in the answer of `POST /v1/apis/publish/uploads`. */
type CreatedUpload = {
  uploadId: string
  uploadUrl: string
}

const toCreatedUpload = (body: unknown): CreatedUpload | undefined => {
  if (!isObject(body)) return undefined

  const { uploadId, uploadUrl } = body

  if (typeof uploadId !== 'string' || typeof uploadUrl !== 'string') return undefined

  return { uploadId, uploadUrl }
}

/** Whether `error` is the abort of an `AbortSignal.timeout`. */
export const isTimeoutError = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'TimeoutError'

/**
 * For `res.json().catch(...)`: an unreadable body counts as no body, but a
 * timeout while reading it goes on to the caller's catch, as for the headers.
 */
export const rethrowTimeout = (error: unknown): undefined => {
  if (isTimeoutError(error)) throw error
  return undefined
}

/** A 502 of the CLI's own, for an answer of the hub that it cannot read. */
const toUnreadable = (message: string): Response =>
  new Response(JSON.stringify({ message }), {
    status: 502,
    headers: { 'content-type': 'application/json' }
  })

/**
 * Steps 1 and 2: make an upload and send the file to its URL. Publishes
 * nothing. A network failure throws, as `fetch` does.
 */
export const storeSchemaUpload = async ({
  origin,
  token,
  bytes,
  filename,
  signal
}: StoreSchemaUploadArgs): Promise<StoredSchemaUpload> => {
  const created = await fetch(
    `${origin}/v1/apis/publish/uploads?${new URLSearchParams([['filename', filename]])}`,
    { method: 'POST', headers: { authorization: `Bearer ${token}` }, signal }
  )

  if (!created.ok) return { type: 'refused', response: created }

  const answer: unknown = await created.json().catch(rethrowTimeout)
  const upload = toCreatedUpload(answer)

  if (upload === undefined) {
    return {
      type: 'refused',
      response: toUnreadable('the hub made an upload, but its answer had no ID or URL')
    }
  }

  // No `Authorization` header: the URL is the credential, and the hub says
  // to send none.
  const stored = await fetch(upload.uploadUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
    signal
  })

  if (!stored.ok) return { type: 'refused', response: stored }

  return { type: 'stored', uploadId: upload.uploadId }
}

/** `publish`: make the API, or add a revision when it exists. `revision`: add a revision only. */
export type SchemaUploadMode = 'publish' | 'revision'

export type PublishSchemaUploadBody = {
  uploadId: string
  owner: string
  /** Unset in `publish` mode: the hub makes the slug from the title of the document. */
  slug?: string
  /** Needed in `publish` mode. In `revision` mode it is a check, and can be unset. */
  visibility?: 'public' | 'private'
  mode: SchemaUploadMode
  /** Where the hub can fetch these bytes. */
  originUrl?: string
  /** `false`: the hub records `originUrl` with refetch off. */
  originRefetch?: false
}

type PublishSchemaUploadArgs = {
  origin: string
  token: string
  body: PublishSchemaUploadBody
  signal?: AbortSignal
}

/** Step 3: publish an upload. The answer is that of the route that takes the file itself. */
export const publishSchemaUpload = ({
  origin,
  token,
  body,
  signal
}: PublishSchemaUploadArgs): Promise<Response> =>
  fetch(`${origin}/v1/apis/publish/from-upload`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
