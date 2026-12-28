import { assertEquals, assertRejects } from '@std/assert'
import { isAccessProtected, withAccessHeaders } from '@/lib/access-token.ts'

const CREDENTIALS = { clientId: 'id.access', clientSecret: 'secret' }

type Sent = {
  url: string
  id: string | null
  secret: string | null
  authorization: string | null
  contentType: string | null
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
      authorization: headers.get('authorization'),
      contentType: headers.get('content-type'),
      method: init?.method ?? 'GET',
      redirect: init?.redirect,
    })
    return Promise.resolve(answers[url]?.() ?? new Response('ok'))
  }
  return { sent, fetchFn }
}

Deno.test('sends the headers to the hosts of the tunnel and of staging, with their subdomains, over https only', () => {
  const covered = [
    'https://skmtc.co.uk/v1/x',
    'https://api.skmtc.co.uk/v1/x',
    'https://acme.skmtc.xyz/srv',
    'https://skmtc.xyz/',
    'https://skmtc.net/',
    'https://api.skmtc.net/v1/x',
  ]
  const notCovered = [
    'http://skmtc.co.uk/',
    'https://skmtc.co.uk:8443/',
    'https://evilskmtc.co.uk/',
    'https://skmtc.co.uk.example.com/',
    'https://skmtc.dev/',
    'https://evilskmtc.net/',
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
    authorization: 'Bearer t',
    contentType: null,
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

Deno.test('follows a 303 after a POST as a GET with no body headers', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/post': () =>
      new Response(null, { status: 303, headers: { location: '/done' } }),
  })
  await withAccessHeaders(fetchFn, CREDENTIALS)('https://skmtc.co.uk/post', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  assertEquals(sent.map(({ url, method, contentType }) => [url, method, contentType]), [
    ['https://skmtc.co.uk/post', 'POST', 'application/json'],
    ['https://skmtc.co.uk/done', 'GET', null],
  ])
})

Deno.test('keeps the body headers on a 307', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/post': () =>
      new Response(null, { status: 307, headers: { location: '/again' } }),
  })
  await withAccessHeaders(fetchFn, CREDENTIALS)('https://skmtc.co.uk/post', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  assertEquals(sent.map(({ method, contentType }) => [method, contentType]), [
    ['POST', 'application/json'],
    ['POST', 'application/json'],
  ])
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

Deno.test('keeps Authorization on a same-origin redirect and drops it for another origin', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://api.skmtc.co.uk/a': () =>
      new Response(null, { status: 302, headers: { location: '/b' } }),
    'https://api.skmtc.co.uk/b': () =>
      new Response(null, { status: 302, headers: { location: 'http://api.skmtc.co.uk/c' } }),
    'https://skmtc.co.uk/d': () =>
      new Response(null, { status: 307, headers: { location: 'https://files.example.com/e' } }),
  })
  const fetchWith = withAccessHeaders(fetchFn, CREDENTIALS)
  await fetchWith('https://api.skmtc.co.uk/a', { headers: { authorization: 'Bearer t' } })
  await fetchWith('https://skmtc.co.uk/d', { headers: { authorization: 'Bearer t' } })
  assertEquals(sent.map(({ url, authorization }) => [url, authorization]), [
    ['https://api.skmtc.co.uk/a', 'Bearer t'],
    ['https://api.skmtc.co.uk/b', 'Bearer t'],
    // Plain http on the same host is another origin.
    ['http://api.skmtc.co.uk/c', null],
    ['https://skmtc.co.uk/d', 'Bearer t'],
    ['https://files.example.com/e', null],
  ])
})

Deno.test('keeps the redirect mode of a Request that comes with no init', async () => {
  const { sent, fetchFn } = fakeFetch({
    'https://skmtc.co.uk/a': () =>
      new Response(null, { status: 302, headers: { location: 'https://example.com/' } }),
  })
  const response = await withAccessHeaders(fetchFn, CREDENTIALS)(
    new Request('https://skmtc.co.uk/a', { redirect: 'manual' }),
  )
  assertEquals([response.status, sent.length, sent[0].redirect], [302, 1, 'manual'])
})
