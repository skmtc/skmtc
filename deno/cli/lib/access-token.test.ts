import { assertEquals, assertRejects } from '@std/assert'
import { isAccessProtected, withAccessHeaders } from '@/lib/access-token.ts'

const CREDENTIALS = { clientId: 'id.access', clientSecret: 'secret' }

type Sent = {
  url: string
  id: string | null
  secret: string | null
  method: string
  redirect: RequestRedirect | undefined
}

/** A fetch that records each request and answers from `answers`, by URL. */
const fakeFetch = (answers: Record<string, () => Response> = {}) => {
  const sent: Sent[] = []
  const fetchFn: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const headers = new Headers(init?.headers)
    sent.push({
      url,
      id: headers.get('CF-Access-Client-Id'),
      secret: headers.get('CF-Access-Client-Secret'),
      method: init?.method ?? 'GET',
      redirect: init?.redirect,
    })
    return Promise.resolve(answers[url]?.() ?? new Response('ok'))
  }
  return { sent, fetchFn }
}

Deno.test('sends the headers to the tunnel hosts and their subdomains, over https only', () => {
  const covered = [
    'https://skmtc.co.uk/v1/x',
    'https://api.skmtc.co.uk/v1/x',
    'https://acme.skmtc.xyz/srv',
    'https://skmtc.xyz/',
  ]
  const notCovered = [
    'http://skmtc.co.uk/',
    'https://skmtc.co.uk:8443/',
    'https://evilskmtc.co.uk/',
    'https://skmtc.co.uk.example.com/',
    'https://skmtc.dev/',
    'https://user:pw@skmtc.co.uk/',
  ]
  assertEquals(
    covered.map((url) => isAccessProtected(new URL(url))),
    covered.map(() => true),
  )
  assertEquals(
    notCovered.map((url) => isAccessProtected(new URL(url))),
    notCovered.map(() => false),
  )
})

Deno.test('adds the two headers for a covered host and keeps the request headers', async () => {
  const { sent, fetchFn } = fakeFetch()
  await withAccessHeaders(fetchFn, CREDENTIALS)(
    'https://api.skmtc.co.uk/v1/user',
    {
      headers: { authorization: 'Bearer t' },
    },
  )
  assertEquals(sent, [{
    url: 'https://api.skmtc.co.uk/v1/user',
    id: 'id.access',
    secret: 'secret',
    method: 'GET',
    redirect: 'manual',
  }])
})

Deno.test('sends a request to any other host unchanged', async () => {
  const { sent, fetchFn } = fakeFetch()
  await withAccessHeaders(fetchFn, CREDENTIALS)(
    'https://api.skmtc.dev/v1/user',
  )
  assertEquals(sent.map(({ id, secret }) => [id, secret]), [[null, null]])
})

Deno.test('drops the headers when a covered host redirects to another host', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/a': () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://skmtc.co.uk/b' },
      }),
    'https://skmtc.co.uk/b': () =>
      new Response(null, {
        status: 307,
        headers: { location: 'https://files.example.com/c' },
      }),
  })
  await withAccessHeaders(fetchFn, CREDENTIALS)('https://skmtc.co.uk/a')
  assertEquals(sent.map(({ url, id }) => [url, id]), [
    ['https://skmtc.co.uk/a', 'id.access'],
    ['https://skmtc.co.uk/b', 'id.access'],
    ['https://files.example.com/c', null],
  ])
})

Deno.test('follows a 303 after a POST as a GET', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/post': () =>
      new Response(null, { status: 303, headers: { location: '/done' } }),
  })
  await withAccessHeaders(fetchFn, CREDENTIALS)('https://skmtc.co.uk/post', {
    method: 'POST',
    body: '{}',
  })
  assertEquals(sent.map(({ url, method }) => [url, method]), [[
    'https://skmtc.co.uk/post',
    'POST',
  ], ['https://skmtc.co.uk/done', 'GET']])
})

Deno.test('leaves a redirect to a caller that handles redirects itself', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/a': () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://example.com/' },
      }),
  })
  const response = await withAccessHeaders(fetchFn, CREDENTIALS)(
    'https://skmtc.co.uk/a',
    { redirect: 'manual' },
  )
  assertEquals([response.status, sent.length, sent[0].id], [
    302,
    1,
    'id.access',
  ])
})

Deno.test('stops a redirect loop', async () => {
  const { fetchFn } = fakeFetch({
    'https://skmtc.co.uk/loop': () =>
      new Response(null, { status: 302, headers: { location: '/loop' } }),
  })
  await assertRejects(
    () => withAccessHeaders(fetchFn, CREDENTIALS)('https://skmtc.co.uk/loop'),
    TypeError,
    'Too many redirects',
  )
})
